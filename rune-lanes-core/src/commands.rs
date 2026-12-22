use serde::{Deserialize, Serialize};

use crate::{
    ActionTarget, HexCoord, MatchActionRequest, MatchError, MatchState, RecordedReplayFrame, Side,
};

/// A transport-independent request to change authoritative Rune Lanes match state.
///
/// `AdvanceAi` is intentionally absent: choosing when an AI acts is application
/// orchestration, while any action it selects must still enter the domain as one
/// of these commands.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum GameCommand {
    PlayCard {
        card_id: String,
        target: ActionTarget,
    },
    MovePiece {
        piece_id: String,
        to: HexCoord,
    },
    Attack {
        attacker_id: String,
        target_id: String,
    },
    ActivateItem {
        carrier_id: String,
        item_id: String,
        target: Option<ActionTarget>,
    },
    ActivateBuilding {
        building_id: String,
    },
    StartAttackPhase,
    StartCardPlay,
    EndTurn,
    PassPriority,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CommandContext {
    pub side: Side,
    pub action_index: u32,
}

#[derive(Clone, Debug)]
pub struct CommandOutcome {
    pub replay_frames: Vec<RecordedReplayFrame>,
}

/// Stable identity of the tabletop rule a rejected [`GameCommand`] broke.
///
/// Identifiers name the physical rule rather than the legacy error, so rules
/// that [`MatchError`] conflates stay distinct: moving to a non-adjacent Hex
/// breaks [`RuleId::MovementAdjacency`] while attacking out of reach breaks
/// [`RuleId::AttackRange`], although both surface as `MatchError::NotAdjacent`.
/// Serialized names are part of the query contract.
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub enum RuleId {
    MatchInProgress,
    ActiveSideActs,
    PrioritySideResponds,
    CardInHand,
    ManaCost,
    ActionPointCost,
    ArenaHex,
    UnoccupiedHex,
    LegalTarget,
    PieceExists,
    PieceOwnership,
    MovementAdjacency,
    /// A Rooted piece cannot move voluntarily.
    PieceNotRooted,
    AttackRange,
    OneAttackPerTurn,
    ItemExists,
    ItemReady,
    BuildingExists,
    BuildingReady,
    StackResolvedFirst,
    StackNotEmpty,
    PriorityRank,
    PhaseAllowsCommand,
    AiAvailable,
}

impl RuleId {
    /// The legacy error this rule reports through at the service boundary.
    #[must_use]
    pub fn legacy_error(self) -> MatchError {
        match self {
            Self::MatchInProgress => MatchError::MatchOver,
            Self::ActiveSideActs => MatchError::NotActiveSide,
            Self::PrioritySideResponds => MatchError::NotPrioritySide,
            Self::CardInHand => MatchError::CardNotFound,
            Self::ManaCost => MatchError::NotEnoughMana,
            Self::ActionPointCost => MatchError::NoActionPoints,
            Self::ArenaHex => MatchError::InvalidHex,
            Self::UnoccupiedHex => MatchError::OccupiedHex,
            Self::LegalTarget => MatchError::InvalidTarget,
            Self::PieceExists => MatchError::PieceNotFound,
            Self::PieceOwnership => MatchError::NotYourPiece,
            Self::MovementAdjacency | Self::AttackRange => MatchError::NotAdjacent,
            Self::OneAttackPerTurn => MatchError::AlreadyAttacked,
            Self::ItemExists => MatchError::ItemNotFound,
            Self::ItemReady => MatchError::ItemExhausted,
            Self::BuildingExists => MatchError::BuildingNotFound,
            Self::BuildingReady => MatchError::BuildingExhausted,
            Self::StackResolvedFirst => MatchError::StackPending,
            Self::StackNotEmpty => MatchError::EmptyStack,
            Self::PriorityRank => MatchError::PriorityTooLow,
            Self::PhaseAllowsCommand => MatchError::WrongPhase,
            Self::AiAvailable => MatchError::AiUnavailable,
            Self::PieceNotRooted => MatchError::PieceRooted,
        }
    }
}

/// A command rejection naming the rule it broke. Converts back into the
/// legacy [`MatchError`] for existing callers.
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub struct RuleViolation {
    pub rule: RuleId,
}

impl RuleViolation {
    /// Classifies a legacy rejection of `command` by the rule it broke. The
    /// command disambiguates errors the legacy surface shares between rules.
    #[must_use]
    pub fn for_command(command: &GameCommand, error: MatchError) -> Self {
        let rule = match error {
            MatchError::MatchOver => RuleId::MatchInProgress,
            MatchError::NotActiveSide => RuleId::ActiveSideActs,
            MatchError::NotPrioritySide => RuleId::PrioritySideResponds,
            MatchError::CardNotFound => RuleId::CardInHand,
            MatchError::NotEnoughMana => RuleId::ManaCost,
            MatchError::NoActionPoints => RuleId::ActionPointCost,
            MatchError::InvalidHex => RuleId::ArenaHex,
            MatchError::OccupiedHex => RuleId::UnoccupiedHex,
            MatchError::InvalidTarget => RuleId::LegalTarget,
            MatchError::PieceNotFound => RuleId::PieceExists,
            MatchError::NotYourPiece => RuleId::PieceOwnership,
            MatchError::NotAdjacent => match command {
                GameCommand::Attack { .. } => RuleId::AttackRange,
                _ => RuleId::MovementAdjacency,
            },
            MatchError::AlreadyAttacked => RuleId::OneAttackPerTurn,
            MatchError::ItemNotFound => RuleId::ItemExists,
            MatchError::ItemExhausted => RuleId::ItemReady,
            MatchError::BuildingNotFound => RuleId::BuildingExists,
            MatchError::BuildingExhausted => RuleId::BuildingReady,
            MatchError::StackPending => RuleId::StackResolvedFirst,
            MatchError::EmptyStack => RuleId::StackNotEmpty,
            MatchError::PriorityTooLow => RuleId::PriorityRank,
            MatchError::WrongPhase => RuleId::PhaseAllowsCommand,
            MatchError::AiUnavailable => RuleId::AiAvailable,
            MatchError::PieceRooted => RuleId::PieceNotRooted,
        };
        Self { rule }
    }
}

impl From<RuleViolation> for MatchError {
    fn from(violation: RuleViolation) -> Self {
        violation.rule.legacy_error()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CommandConversionError {
    AdvanceAiIsApplicationOrchestration,
}

impl GameCommand {
    /// [`Self::validate`], reporting a rejection as the legacy [`MatchError`].
    pub fn check(&self, state: &MatchState, context: CommandContext) -> Result<(), MatchError> {
        self.validate(state, context).map_err(MatchError::from)
    }

    /// Checks the command against the authoritative rules without mutating
    /// `state`, naming the rule a rejected command broke. Query-side legality
    /// checks use this exact path so presentation code never grows a competing
    /// rule implementation.
    ///
    /// Turn, movement, and attack commands are judged by the read-only rule
    /// kernel the action path itself runs. Other commands still run against a
    /// clone whose mutation is discarded, unless the action path's read-only
    /// guards already reject them.
    pub fn validate(
        &self,
        state: &MatchState,
        context: CommandContext,
    ) -> Result<(), RuleViolation> {
        self.validate_reusing(state, context, &mut None)
    }

    /// [`Self::validate`] for checking many commands against the same `state`.
    ///
    /// Start with `trial` as `None` and pass it to every call. It keeps the
    /// clone of `state` that commands run against. A rejected command leaves
    /// that clone unchanged, so only an accepted command costs a new one.
    pub(crate) fn validate_reusing(
        &self,
        state: &MatchState,
        context: CommandContext,
        trial: &mut Option<MatchState>,
    ) -> Result<(), RuleViolation> {
        let request = self.clone().into_match_action_request();
        if let Some(verdict) = state.validate_turn_command(context.side, &request) {
            return verdict;
        }
        let classify = |error| RuleViolation::for_command(self, error);
        state
            .check_action_preconditions(context.side, &request)
            .map_err(classify)?;
        let candidate = trial.get_or_insert_with(|| state.legality_trial_clone());
        self.clone()
            .execute_compatibility(candidate, context)
            .map_err(classify)?;
        *trial = None;
        Ok(())
    }

    /// Compatibility execution while the aggregate is migrated to
    /// `decide -> domain events -> evolve`.
    ///
    /// New infrastructure should depend on `GameCommand`, not on the legacy
    /// transport-shaped `MatchActionRequest` type. This method deliberately
    /// keeps the current rules implementation and replay semantics unchanged.
    pub fn execute_compatibility(
        self,
        state: &mut MatchState,
        context: CommandContext,
    ) -> Result<CommandOutcome, MatchError> {
        let replay_frames = state.apply_action_recording_for_side(
            context.side,
            self.into_match_action_request(),
            context.action_index,
        )?;
        Ok(CommandOutcome { replay_frames })
    }

    pub fn into_match_action_request(self) -> MatchActionRequest {
        match self {
            Self::PlayCard { card_id, target } => MatchActionRequest::PlayCard { card_id, target },
            Self::MovePiece { piece_id, to } => MatchActionRequest::MovePiece { piece_id, to },
            Self::Attack {
                attacker_id,
                target_id,
            } => MatchActionRequest::Attack {
                attacker_id,
                target_id,
            },
            Self::ActivateItem {
                carrier_id,
                item_id,
                target,
            } => MatchActionRequest::ActivateItem {
                carrier_id,
                item_id,
                target,
            },
            Self::ActivateBuilding { building_id } => {
                MatchActionRequest::ActivateBuilding { building_id }
            }
            Self::StartAttackPhase => MatchActionRequest::StartAttackPhase,
            Self::StartCardPlay => MatchActionRequest::StartCardPlay,
            Self::EndTurn => MatchActionRequest::EndTurn,
            Self::PassPriority => MatchActionRequest::PassPriority,
        }
    }
}

impl TryFrom<MatchActionRequest> for GameCommand {
    type Error = CommandConversionError;

    fn try_from(request: MatchActionRequest) -> Result<Self, Self::Error> {
        Ok(match request {
            MatchActionRequest::PlayCard { card_id, target } => Self::PlayCard { card_id, target },
            MatchActionRequest::MovePiece { piece_id, to } => Self::MovePiece { piece_id, to },
            MatchActionRequest::Attack {
                attacker_id,
                target_id,
            } => Self::Attack {
                attacker_id,
                target_id,
            },
            MatchActionRequest::ActivateItem {
                carrier_id,
                item_id,
                target,
            } => Self::ActivateItem {
                carrier_id,
                item_id,
                target,
            },
            MatchActionRequest::ActivateBuilding { building_id } => {
                Self::ActivateBuilding { building_id }
            }
            MatchActionRequest::StartAttackPhase => Self::StartAttackPhase,
            MatchActionRequest::StartCardPlay => Self::StartCardPlay,
            MatchActionRequest::EndTurn => Self::EndTurn,
            MatchActionRequest::PassPriority => Self::PassPriority,
            MatchActionRequest::AdvanceAi => {
                return Err(CommandConversionError::AdvanceAiIsApplicationOrchestration);
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn commands_roundtrip_as_stable_tagged_domain_contract() {
        let command = GameCommand::MovePiece {
            piece_id: "unit-1".to_string(),
            to: HexCoord { q: 1, r: -1 },
        };
        let encoded = serde_json::to_value(&command).unwrap();
        let decoded: GameCommand = serde_json::from_value(encoded.clone()).unwrap();

        assert_eq!(decoded, command);
        assert_eq!(encoded["type"], "movePiece");
        assert_eq!(encoded["pieceId"], "unit-1");
    }

    #[test]
    fn advance_ai_is_not_a_domain_command() {
        assert_eq!(
            GameCommand::try_from(MatchActionRequest::AdvanceAi),
            Err(CommandConversionError::AdvanceAiIsApplicationOrchestration)
        );
    }

    #[test]
    fn command_check_does_not_mutate_authoritative_state() {
        let state = MatchState::new_with_seed(7);
        let before = state.to_snapshot_json().unwrap();

        GameCommand::StartAttackPhase
            .check(
                &state,
                CommandContext {
                    side: Side::Player,
                    action_index: 0,
                },
            )
            .unwrap();

        assert_eq!(state.to_snapshot_json().unwrap(), before);
    }

    const ALL_MATCH_ERRORS: [MatchError; 23] = [
        MatchError::MatchOver,
        MatchError::NotActiveSide,
        MatchError::NotPrioritySide,
        MatchError::CardNotFound,
        MatchError::NotEnoughMana,
        MatchError::NoActionPoints,
        MatchError::InvalidHex,
        MatchError::OccupiedHex,
        MatchError::InvalidTarget,
        MatchError::PieceNotFound,
        MatchError::NotYourPiece,
        MatchError::NotAdjacent,
        MatchError::AlreadyAttacked,
        MatchError::ItemNotFound,
        MatchError::ItemExhausted,
        MatchError::BuildingNotFound,
        MatchError::BuildingExhausted,
        MatchError::StackPending,
        MatchError::EmptyStack,
        MatchError::PriorityTooLow,
        MatchError::WrongPhase,
        MatchError::AiUnavailable,
        MatchError::PieceRooted,
    ];

    fn move_command() -> GameCommand {
        GameCommand::MovePiece {
            piece_id: "unit-1".to_string(),
            to: HexCoord { q: 3, r: 0 },
        }
    }

    fn attack_command() -> GameCommand {
        GameCommand::Attack {
            attacker_id: "unit-1".to_string(),
            target_id: "unit-2".to_string(),
        }
    }

    #[test]
    fn rule_violations_convert_back_to_the_legacy_error() {
        for command in [move_command(), attack_command(), GameCommand::EndTurn] {
            for error in ALL_MATCH_ERRORS {
                let violation = RuleViolation::for_command(&command, error.clone());
                assert_eq!(MatchError::from(violation), error, "{command:?}");
            }
        }
    }

    #[test]
    fn movement_adjacency_and_attack_range_are_distinct_rules() {
        let movement = RuleViolation::for_command(&move_command(), MatchError::NotAdjacent);
        let attack = RuleViolation::for_command(&attack_command(), MatchError::NotAdjacent);

        assert_eq!(movement.rule, RuleId::MovementAdjacency);
        assert_eq!(attack.rule, RuleId::AttackRange);
    }

    #[test]
    fn rule_violations_serialize_with_stable_rule_names() {
        assert_eq!(
            serde_json::to_value(RuleViolation {
                rule: RuleId::AttackRange
            })
            .unwrap(),
            serde_json::json!({ "rule": "attackRange" })
        );
    }

    #[test]
    fn validate_reports_the_broken_rule_without_mutation() {
        let state = MatchState::new_with_seed(7);
        let before = state.to_snapshot_json().unwrap();

        let violation = GameCommand::StartAttackPhase
            .validate(
                &state,
                CommandContext {
                    side: Side::Opponent,
                    action_index: 0,
                },
            )
            .unwrap_err();

        assert_eq!(violation.rule, RuleId::ActiveSideActs);
        assert_eq!(state.to_snapshot_json().unwrap(), before);
    }
}
