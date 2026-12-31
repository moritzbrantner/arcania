mod actions;
mod ai_turn;
mod auras;
mod board;
#[path = "card_interactions.rs"]
mod card_interactions;
mod card_play;
mod combat;
mod construction;
mod effects;
mod ids;
mod items;
mod pieces;
mod projection;
mod replay;
#[cfg(any(test, debug_assertions))]
pub mod scenarios;
mod serialization;
mod solo_ai_policy;
mod stack;
mod statuses;
mod turn_flow;
mod turn_rules;
mod types;
pub(crate) use card_interactions::{
    effect_can_target_caster_hero, sequence_has_reachable_target, step_condition_is_reachable,
};
pub use replay::*;
pub(crate) use statuses::has_status;
pub use statuses::{MAX_STATUS_DURATION_TURNS, StatusEffect, StatusKind};
pub use types::*;
pub(crate) use types::{DestroyedUnit, PieceView, StatBonus};

use auras::AuraBonus;
use board::piece_can_attack;
use construction::mana_with_progression;
use effects::{AppliedStatDelta, apply_ap_delta};
pub use solo_ai_policy::{
    AiPolicyConfig, AiPolicyConfigError, AiPolicyDefinition, SoloAiPolicy, SoloAiRuleId,
    default_policy_config_path,
};
use solo_ai_policy::{SoloAiActionIntent, SoloAiCarriedItem, SoloAiDecision, SoloAiView};

#[cfg(test)]
use serde_json::json;

#[cfg(test)]
mod tests;
