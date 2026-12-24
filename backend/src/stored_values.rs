//! How domain values are written to and read from SQLite columns, for every SQLite module.
//!
//! Database encoding is not a game rule and must not leak into `rune-lanes-core`.

use crate::identity::BoardVisualMode;
use crate::match_session::{HeroType, Side};

pub(crate) fn side_to_db(side: Side) -> &'static str {
    match side {
        Side::Player => "player",
        Side::Opponent => "opponent",
        Side::PlayerTwo => "playerTwo",
        Side::OpponentTwo => "opponentTwo",
    }
}

pub(crate) fn side_from_db(value: &str) -> Option<Side> {
    match value {
        "player" => Some(Side::Player),
        "opponent" => Some(Side::Opponent),
        "playerTwo" => Some(Side::PlayerTwo),
        "opponentTwo" => Some(Side::OpponentTwo),
        _ => None,
    }
}

pub(crate) fn hero_type_to_db(hero_type: HeroType) -> &'static str {
    match hero_type {
        HeroType::Runekeeper => "runekeeper",
        HeroType::Pyromancer => "pyromancer",
        HeroType::Chronomancer => "chronomancer",
        HeroType::Warden => "warden",
        HeroType::Battlemage => "battlemage",
        HeroType::Barbarian => "barbarian",
        HeroType::Archer => "archer",
        HeroType::Builder => "builder",
    }
}

pub(crate) fn hero_type_from_db(value: &str) -> Option<HeroType> {
    match value {
        "runekeeper" => Some(HeroType::Runekeeper),
        "pyromancer" => Some(HeroType::Pyromancer),
        "chronomancer" => Some(HeroType::Chronomancer),
        "warden" => Some(HeroType::Warden),
        "battlemage" => Some(HeroType::Battlemage),
        "barbarian" => Some(HeroType::Barbarian),
        "archer" => Some(HeroType::Archer),
        "builder" => Some(HeroType::Builder),
        _ => None,
    }
}

/// A stored Hero choice that this version does not know becomes the default Hero.
pub(crate) fn hero_type_from_db_or_default(value: &str) -> HeroType {
    hero_type_from_db(value).unwrap_or_default()
}

pub(crate) fn board_visual_mode_to_db(mode: BoardVisualMode) -> &'static str {
    match mode {
        BoardVisualMode::TwoD => "2d",
        BoardVisualMode::ThreeD => "3d",
    }
}

pub(crate) fn board_visual_mode_from_db(value: &str) -> BoardVisualMode {
    match value {
        "2d" => BoardVisualMode::TwoD,
        _ => BoardVisualMode::ThreeD,
    }
}
