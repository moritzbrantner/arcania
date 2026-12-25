//! The server's settings, read from the environment once at startup. README "Server settings"
//! documents them.

use crate::allowed_origins::AllowedOrigins;
use std::error::Error;
use std::ffi::OsString;
use std::fmt;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::str::FromStr;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ServerConfig {
    pub listen: SocketAddr,
    pub database_path: PathBuf,
    /// The built frontend, served for every path that is not an API route.
    pub frontend_dir: PathBuf,
    pub allowed_origins: AllowedOrigins,
}

#[derive(Debug, PartialEq, Eq)]
pub struct ConfigError {
    variable: &'static str,
    value: OsString,
    expected: &'static str,
}

impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "{} should be {}, not {:?}",
            self.variable, self.expected, self.value
        )
    }
}

impl Error for ConfigError {}

impl ServerConfig {
    pub fn from_environment() -> Result<Self, ConfigError> {
        Self::from_variables(std::env::var_os)
    }

    fn from_variables(
        variable: impl Fn(&'static str) -> Option<OsString>,
    ) -> Result<Self, ConfigError> {
        let address = parsed(
            &variable,
            "RUNE_LANES_BIND_ADDRESS",
            "an IP address",
            IpAddr::V4(Ipv4Addr::LOCALHOST),
        )?;
        let port = parsed(&variable, "PORT", "a TCP port number", 4000)?;
        Ok(Self {
            listen: SocketAddr::new(address, port),
            database_path: path(&variable, "RUNE_LANES_DB_PATH", "data/rune-lanes.sqlite3")?,
            frontend_dir: path(&variable, "RUNE_LANES_FRONTEND_DIR", "frontend/dist")?,
            allowed_origins: parsed(
                &variable,
                "RUNE_LANES_ALLOWED_ORIGINS",
                "a comma-separated list of origins like https://play.example.com, \
                 in lower case and without path or default port",
                AllowedOrigins::default(),
            )?,
        })
    }
}

fn parsed<T: FromStr>(
    variable: impl Fn(&'static str) -> Option<OsString>,
    name: &'static str,
    expected: &'static str,
    default: T,
) -> Result<T, ConfigError> {
    let Some(value) = variable(name) else {
        return Ok(default);
    };
    value
        .to_str()
        .and_then(|text| text.parse().ok())
        .ok_or(ConfigError {
            variable: name,
            value,
            expected,
        })
}

fn path(
    variable: impl Fn(&'static str) -> Option<OsString>,
    name: &'static str,
    default: &str,
) -> Result<PathBuf, ConfigError> {
    match variable(name) {
        None => Ok(PathBuf::from(default)),
        Some(value) if value.is_empty() => Err(ConfigError {
            variable: name,
            value,
            expected: "a path",
        }),
        Some(value) => Ok(PathBuf::from(value)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(variables: &[(&str, &str)]) -> Result<ServerConfig, ConfigError> {
        ServerConfig::from_variables(|name| {
            variables
                .iter()
                .find(|(key, _)| *key == name)
                .map(|(_, value)| OsString::from(value))
        })
    }

    #[test]
    fn defaults_serve_the_checkout_on_loopback() {
        assert_eq!(
            config(&[]).unwrap(),
            ServerConfig {
                listen: "127.0.0.1:4000".parse().unwrap(),
                database_path: PathBuf::from("data/rune-lanes.sqlite3"),
                frontend_dir: PathBuf::from("frontend/dist"),
                allowed_origins: AllowedOrigins::default(),
            }
        );
    }

    #[test]
    fn every_setting_can_be_overridden() {
        assert_eq!(
            config(&[
                ("RUNE_LANES_BIND_ADDRESS", "::"),
                ("PORT", "8080"),
                ("RUNE_LANES_DB_PATH", "/tmp/rune-lanes-test.sqlite3"),
                ("RUNE_LANES_FRONTEND_DIR", "/srv/rune-lanes"),
                ("RUNE_LANES_ALLOWED_ORIGINS", "https://play.example.com"),
            ])
            .unwrap(),
            ServerConfig {
                listen: "[::]:8080".parse().unwrap(),
                database_path: PathBuf::from("/tmp/rune-lanes-test.sqlite3"),
                frontend_dir: PathBuf::from("/srv/rune-lanes"),
                allowed_origins: "https://play.example.com".parse().unwrap(),
            }
        );
    }

    #[test]
    fn a_bad_value_names_its_variable() {
        for (name, value, message) in [
            (
                "PORT",
                "http",
                "PORT should be a TCP port number, not \"http\"",
            ),
            (
                "RUNE_LANES_BIND_ADDRESS",
                "localhost",
                "RUNE_LANES_BIND_ADDRESS should be an IP address, not \"localhost\"",
            ),
            (
                "RUNE_LANES_DB_PATH",
                "",
                "RUNE_LANES_DB_PATH should be a path, not \"\"",
            ),
            (
                "RUNE_LANES_ALLOWED_ORIGINS",
                "*",
                "RUNE_LANES_ALLOWED_ORIGINS should be a comma-separated list of origins like \
                 https://play.example.com, in lower case and without path or default port, \
                 not \"*\"",
            ),
        ] {
            assert_eq!(config(&[(name, value)]).unwrap_err().to_string(), message);
        }
    }
}
