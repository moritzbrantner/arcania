use super::{SharedMatchFormat, SharedMatchStatus};

impl SharedMatchStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Setup => "setup",
            Self::Active => "active",
            Self::Completed => "completed",
            Self::Forfeited => "forfeited",
        }
    }

    pub(super) fn from_db(value: &str) -> Self {
        match value {
            "setup" => Self::Setup,
            "active" => Self::Active,
            "completed" => Self::Completed,
            "forfeited" => Self::Forfeited,
            _ => Self::Setup,
        }
    }
}

impl SharedMatchFormat {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Duel => "duel",
            Self::TwoVTwo => "twoVTwo",
        }
    }

    pub(super) fn from_db(value: &str) -> Self {
        match value {
            "twoVTwo" => Self::TwoVTwo,
            _ => Self::Duel,
        }
    }
}
