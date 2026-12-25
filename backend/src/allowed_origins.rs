//! Which websites may call the server from a browser.
//!
//! A page served by this server always may. Other origins have to be listed. Browsers enforce
//! this for HTTP requests from the CORS headers. They do not enforce it for WebSockets, so the
//! server refuses those itself.

use axum::Router;
use axum::extract::{Request, State};
use axum::http::header::{HOST, ORIGIN, UPGRADE};
use axum::http::uri::{Authority, Uri};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode};
use axum::middleware::{Next, from_fn_with_state};
use axum::response::{IntoResponse, Response};
use std::str::FromStr;
use std::sync::Arc;
use tower_http::cors::{Any, CorsLayer};

/// The origins that may call the server besides its own. Empty by default.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct AllowedOrigins(Arc<[HeaderValue]>);

#[derive(Debug, PartialEq, Eq)]
pub struct InvalidOrigin;

impl FromStr for AllowedOrigins {
    type Err = InvalidOrigin;

    /// Reads a comma-separated list. A blank text is an empty list.
    fn from_str(text: &str) -> Result<Self, InvalidOrigin> {
        if text.trim().is_empty() {
            return Ok(Self::default());
        }
        text.split(',')
            .map(|origin| parse_origin(origin.trim()))
            .collect::<Result<_, _>>()
            .map(Self)
    }
}

/// Accepts only the exact form a browser sends, because any other form would never match.
fn parse_origin(text: &str) -> Result<HeaderValue, InvalidOrigin> {
    let (scheme, authority) = text.split_once("://").ok_or(InvalidOrigin)?;
    let default_port = match scheme {
        "http" => 80,
        "https" => 443,
        _ => return Err(InvalidOrigin),
    };
    let parsed: Authority = authority.parse().map_err(|_| InvalidOrigin)?;
    let port = parsed.as_str().strip_prefix(parsed.host());
    let port_is_canonical = match port {
        Some("") => true,
        Some(port) => parsed
            .port_u16()
            .is_some_and(|number| number != default_port && port == format!(":{number}")),
        // User information before the host.
        None => false,
    };
    let host_is_canonical = !parsed.host().is_empty()
        && !parsed.host().contains('*')
        && parsed.host() == parsed.host().to_ascii_lowercase();
    if !port_is_canonical || !host_is_canonical {
        return Err(InvalidOrigin);
    }
    HeaderValue::from_str(text).map_err(|_| InvalidOrigin)
}

impl AllowedOrigins {
    /// Applies the rule to every route already in `router`.
    pub(crate) fn protect<S: Clone + Send + Sync + 'static>(&self, router: Router<S>) -> Router<S> {
        let cors = CorsLayer::new()
            .allow_origin(self.0.to_vec())
            .allow_methods([Method::GET, Method::POST, Method::PATCH, Method::DELETE])
            .allow_headers(Any);
        router
            .layer(from_fn_with_state(self.clone(), refuse_foreign_websocket))
            .layer(cors)
    }

    /// Clients that are not browsers send no `Origin`. They are not what this rule is about.
    fn allows(&self, headers: &HeaderMap) -> bool {
        headers
            .get(ORIGIN)
            .is_none_or(|origin| self.0.contains(origin) || is_own_origin(origin, headers))
    }
}

/// The page came from the address it calls. The scheme is not compared, because a proxy that
/// ends TLS hides it.
fn is_own_origin(origin: &HeaderValue, headers: &HeaderMap) -> bool {
    let origin = origin
        .to_str()
        .ok()
        .and_then(|origin| origin.parse::<Uri>().ok());
    let origin_host = origin.as_ref().and_then(Uri::authority);
    let host = headers.get(HOST).and_then(|host| host.to_str().ok());
    matches!((origin_host, host), (Some(origin), Some(host)) if origin.as_str().eq_ignore_ascii_case(host))
}

async fn refuse_foreign_websocket(
    State(allowed): State<AllowedOrigins>,
    request: Request,
    next: Next,
) -> Response {
    if request.headers().contains_key(UPGRADE) && !allowed.allows(request.headers()) {
        return (StatusCode::FORBIDDEN, "this origin may not connect").into_response();
    }
    next.run(request).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_list_keeps_every_origin() {
        let origins: AllowedOrigins =
            "https://play.example.com, http://localhost:5173,http://[::1]:8080"
                .parse()
                .unwrap();
        assert_eq!(
            *origins.0,
            [
                "https://play.example.com",
                "http://localhost:5173",
                "http://[::1]:8080"
            ]
        );
    }

    #[test]
    fn a_blank_list_allows_no_other_origin() {
        assert_eq!("".parse(), Ok(AllowedOrigins::default()));
        assert_eq!(" ".parse(), Ok(AllowedOrigins::default()));
    }

    #[test]
    fn a_text_no_browser_sends_is_refused() {
        for text in [
            "*",
            "null",
            "play.example.com",
            "ftp://play.example.com",
            "https://",
            "https://*.example.com",
            "https://play.example.com/",
            "https://play.example.com/game",
            "https://Play.example.com",
            "https://play.example.com:443",
            "http://play.example.com:80",
            "https://play.example.com:",
            "https://play.example.com:99999",
            "https://user@play.example.com",
            "https://play.example.com https://other.example.com",
            "https://play.example.com,",
        ] {
            assert_eq!(text.parse::<AllowedOrigins>(), Err(InvalidOrigin), "{text}");
        }
    }
}
