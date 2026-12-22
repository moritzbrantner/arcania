//! Bounded typed statuses on Units and Heroes.
//!
//! A piece carries at most one [`StatusEffect`] per [`StatusKind`]. Durations
//! count the affected player's turns, measured at the end of each of their
//! Movement Phases, and reapplying a status keeps the longer remaining duration.

use serde::{Deserialize, Serialize};

use super::{MatchState, RecordedReplayFrame, ReplayEvent, Side};

/// Upper bound on a status duration in the affected player's turns.
pub const MAX_STATUS_DURATION_TURNS: u8 = 5;

/// A typed status a card can apply to a Unit or Hero.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StatusKind {
    /// Prevents voluntary movement only. A Rooted piece may still attack and
    /// take every other otherwise-legal action.
    Rooted,
}

impl StatusKind {
    pub fn label(self) -> &'static str {
        match self {
            Self::Rooted => "Rooted",
        }
    }
}

/// One status on a piece.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusEffect {
    pub kind: StatusKind,
    /// The affected player's Movement Phases this status still counts,
    /// including the current one while that player is in Movement Phase. It
    /// expires at the end of the last counted Movement Phase.
    pub remaining_turns: u8,
}

pub(crate) fn has_status(statuses: &[StatusEffect], kind: StatusKind) -> bool {
    statuses.iter().any(|status| status.kind == kind)
}

/// Applies `kind` for `turns`, keeping the longer remaining duration if the
/// piece already has it. Returns the remaining duration afterwards.
fn apply_status(statuses: &mut Vec<StatusEffect>, kind: StatusKind, turns: u8) -> u8 {
    let turns = turns.min(MAX_STATUS_DURATION_TURNS);
    match statuses.iter_mut().find(|status| status.kind == kind) {
        Some(status) => {
            status.remaining_turns = status.remaining_turns.max(turns);
            status.remaining_turns
        }
        None => {
            statuses.push(StatusEffect {
                kind,
                remaining_turns: turns,
            });
            turns
        }
    }
}

/// Counts one finished Movement Phase and returns the statuses that expired.
fn count_movement_phase(statuses: &mut Vec<StatusEffect>) -> Vec<StatusKind> {
    let mut expired = Vec::new();
    statuses.retain_mut(|status| {
        status.remaining_turns = status.remaining_turns.saturating_sub(1);
        if status.remaining_turns == 0 {
            expired.push(status.kind);
            false
        } else {
            true
        }
    });
    expired
}

impl MatchState {
    fn piece_statuses_mut(&mut self, piece_id: &str) -> Option<&mut Vec<StatusEffect>> {
        if let Some(side) = self
            .participant_sides()
            .into_iter()
            .find(|side| self.player_ref(*side).hero.id == piece_id)
        {
            return Some(&mut self.player_mut(side).hero.statuses);
        }
        self.board
            .units
            .iter_mut()
            .find(|unit| unit.id == piece_id)
            .map(|unit| &mut unit.statuses)
    }

    /// Applies a status from a card resolved by `side` and records it.
    pub(super) fn apply_status_to_piece(
        &mut self,
        side: Side,
        piece_id: &str,
        kind: StatusKind,
        turns: u8,
        frames: &mut Vec<RecordedReplayFrame>,
        action_index: Option<u32>,
    ) {
        if turns == 0 {
            return;
        }
        let Some(statuses) = self.piece_statuses_mut(piece_id) else {
            return;
        };
        let remaining_turns = apply_status(statuses, kind, turns);
        self.record_replay_frame(
            frames,
            action_index,
            ReplayEvent::StatusApplied {
                side,
                piece_id: piece_id.to_string(),
                status: kind,
                remaining_turns,
            },
        );
    }

    /// Counts the Movement Phase `side` just finished against the statuses on
    /// its Hero and Units, removing and recording the ones that expire.
    pub(super) fn count_movement_phase_for_statuses(
        &mut self,
        side: Side,
        frames: &mut Vec<RecordedReplayFrame>,
        action_index: Option<u32>,
    ) {
        let mut expired = Vec::new();
        {
            let hero = &mut self.player_mut(side).hero;
            for kind in count_movement_phase(&mut hero.statuses) {
                expired.push((hero.id.clone(), kind));
            }
        }
        for unit in self.board.units.iter_mut().filter(|unit| unit.side == side) {
            for kind in count_movement_phase(&mut unit.statuses) {
                expired.push((unit.id.clone(), kind));
            }
        }
        for (piece_id, status) in expired {
            self.record_replay_frame(
                frames,
                action_index,
                ReplayEvent::StatusExpired {
                    side,
                    piece_id,
                    status,
                },
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reapplication_keeps_the_longer_duration_without_stacking() {
        let mut statuses = Vec::new();
        assert_eq!(apply_status(&mut statuses, StatusKind::Rooted, 2), 2);
        assert_eq!(apply_status(&mut statuses, StatusKind::Rooted, 1), 2);
        assert_eq!(apply_status(&mut statuses, StatusKind::Rooted, 3), 3);
        assert_eq!(
            statuses,
            vec![StatusEffect {
                kind: StatusKind::Rooted,
                remaining_turns: 3
            }]
        );
        assert_eq!(
            apply_status(&mut statuses, StatusKind::Rooted, u8::MAX),
            MAX_STATUS_DURATION_TURNS
        );
    }

    #[test]
    fn counting_movement_phases_expires_at_zero() {
        let mut statuses = vec![StatusEffect {
            kind: StatusKind::Rooted,
            remaining_turns: 2,
        }];
        assert!(count_movement_phase(&mut statuses).is_empty());
        assert_eq!(statuses[0].remaining_turns, 1);
        assert_eq!(
            count_movement_phase(&mut statuses),
            vec![StatusKind::Rooted]
        );
        assert!(statuses.is_empty());
    }
}
