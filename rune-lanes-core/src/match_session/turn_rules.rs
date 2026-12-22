//! Read-only rules for turn flow, movement, and attacks.
//!
//! Each rule check names the [`RuleId`] it enforces and never mutates state.
//! The command path, the AI, and legality queries all call these functions, so
//! the turn, movement, and attack rules have one implementation.

use super::{HexCoord, MatchActionRequest, MatchState, Phase, PieceView, Side, piece_can_attack};
use crate::commands::{RuleId, RuleViolation};

fn broke(rule: RuleId) -> RuleViolation {
    RuleViolation { rule }
}

fn require(holds: bool, rule: RuleId) -> Result<(), RuleViolation> {
    if holds { Ok(()) } else { Err(broke(rule)) }
}

impl MatchState {
    /// The full rule set of a turn, movement, or attack command, or `None` for
    /// commands whose legality the kernel does not own yet.
    ///
    /// A command these rules accept cannot be rejected by execution, so the
    /// legality query needs no trial clone for them.
    pub(crate) fn validate_turn_command(
        &self,
        side: Side,
        request: &MatchActionRequest,
    ) -> Option<Result<(), RuleViolation>> {
        Some(match request {
            MatchActionRequest::MovePiece { piece_id, to } => self
                .turn_command_window(side, request)?
                .and_then(|()| self.movement_rules(side, piece_id, *to).map(|_| ())),
            MatchActionRequest::Attack {
                attacker_id,
                target_id,
            } => self
                .turn_command_window(side, request)?
                .and_then(|()| self.attack_rules(side, attacker_id, target_id).map(|_| ())),
            MatchActionRequest::StartAttackPhase => self
                .turn_command_window(side, request)?
                .and_then(|()| self.start_attack_phase_rules()),
            MatchActionRequest::StartCardPlay => self
                .turn_command_window(side, request)?
                .and_then(|()| self.start_card_play_rules()),
            MatchActionRequest::EndTurn => self.turn_command_window(side, request)?,
            _ => return None,
        })
    }

    /// Who may act and in which phase, checked before a turn, movement, or
    /// attack command touches any piece. `None` for other commands.
    pub(super) fn turn_command_window(
        &self,
        side: Side,
        request: &MatchActionRequest,
    ) -> Option<Result<(), RuleViolation>> {
        let phase = match request {
            MatchActionRequest::MovePiece { .. } => Some(Phase::Movement),
            MatchActionRequest::Attack { .. } => Some(Phase::Attack),
            MatchActionRequest::EndTurn => Some(Phase::CardPlay),
            MatchActionRequest::StartAttackPhase | MatchActionRequest::StartCardPlay => None,
            _ => return None,
        };
        Some(self.turn_window(side, phase))
    }

    fn turn_window(&self, side: Side, phase: Option<Phase>) -> Result<(), RuleViolation> {
        require(self.phase != Phase::MatchOver, RuleId::MatchInProgress)?;
        self.active_side_acts(side)?;
        if let Some(phase) = phase {
            self.phase_rule(phase)?;
        }
        Ok(())
    }

    /// Only the active, not knocked-out side acts, and only once the stack has
    /// resolved.
    pub(super) fn active_side_acts(&self, side: Side) -> Result<(), RuleViolation> {
        require(!self.player_ref(side).knocked_out, RuleId::ActiveSideActs)?;
        require(self.action_stack.is_empty(), RuleId::StackResolvedFirst)?;
        require(side == self.active_side, RuleId::ActiveSideActs)
    }

    pub(super) fn phase_rule(&self, phase: Phase) -> Result<(), RuleViolation> {
        require(self.phase == phase, RuleId::PhaseAllowsCommand)
    }

    /// The attack phase starts from the movement phase.
    pub(super) fn start_attack_phase_rules(&self) -> Result<(), RuleViolation> {
        self.phase_rule(Phase::Movement)
    }

    /// Card play starts from the attack phase when Cards may already be played
    /// during movement, otherwise from movement or attack.
    pub(super) fn start_card_play_rules(&self) -> Result<(), RuleViolation> {
        if self.ruleset.turn.movement_card_play {
            self.phase_rule(Phase::Attack)
        } else {
            require(
                matches!(self.phase, Phase::Movement | Phase::Attack),
                RuleId::PhaseAllowsCommand,
            )
        }
    }

    /// An owned, not Rooted piece with an Action Point steps to an adjacent, unoccupied
    /// arena Hex. Returns the moving piece.
    pub(super) fn movement_rules(
        &self,
        side: Side,
        piece_id: &str,
        to: HexCoord,
    ) -> Result<PieceView, RuleViolation> {
        let piece = self
            .piece_view(piece_id)
            .ok_or(broke(RuleId::PieceExists))?;
        require(piece.side == side, RuleId::PieceOwnership)?;
        require(!piece.rooted, RuleId::PieceNotRooted)?;
        require(piece.ap_remaining > 0, RuleId::ActionPointCost)?;
        require(self.board.is_valid(to), RuleId::ArenaHex)?;
        require(piece.position.is_adjacent(to), RuleId::MovementAdjacency)?;
        require(!self.is_occupied(to), RuleId::UnoccupiedHex)?;
        Ok(piece)
    }

    /// An owned piece with an Action Point that has not attacked this turn
    /// attacks an enemy piece within its attack range.
    pub(super) fn attack_rules(
        &self,
        side: Side,
        attacker_id: &str,
        target_id: &str,
    ) -> Result<(), RuleViolation> {
        let attacker = self
            .piece_view(attacker_id)
            .ok_or(broke(RuleId::PieceExists))?;
        let target = self
            .piece_view(target_id)
            .ok_or(broke(RuleId::PieceExists))?;
        require(attacker.side == side, RuleId::PieceOwnership)?;
        require(target.side.team() != side.team(), RuleId::LegalTarget)?;
        require(attacker.ap_remaining > 0, RuleId::ActionPointCost)?;
        require(!attacker.has_attacked, RuleId::OneAttackPerTurn)?;
        require(piece_can_attack(&attacker, &target), RuleId::AttackRange)
    }
}
