//! Which Hero appearance each side of a match shows (ADR 0021).
//!
//! An appearance is presentation metadata of the response. It is read when a match is sent to a
//! client and never stored with the match, so results, replays and snapshots do not depend on it.

use crate::http_types::{
    HeroAppearanceAssignment, HeroAppearanceAssignmentSource, MatchResponse, SharedMatchResponse,
};
use crate::match_session::{HeroType, RecordedReplayFrame, Side};
use crate::match_store::{SqliteMatchStore, StoredMatch, StoredSharedMatch};
use crate::progression::{ProgressionError, ProgressionModule, default_hero_appearance_id};

/// The Solo match response. The owner's selection is shown for the player's Hero only.
pub(crate) fn solo_match_response(
    store: &mut SqliteMatchStore,
    stored: StoredMatch,
    owner_user_id: Option<i64>,
    replay_frames: &[RecordedReplayFrame],
) -> Result<MatchResponse, ProgressionError> {
    let heroes = [
        Side::Player,
        Side::Opponent,
        Side::PlayerTwo,
        Side::OpponentTwo,
    ]
    .into_iter()
    .filter_map(|side| {
        let participant = stored.state.participant_for_public(side)?;
        let user_id = owner_user_id.filter(|_| side == Side::Player);
        Some((side, participant.hero.hero_type, user_id))
    });
    let appearances = assignments(store, heroes)?;
    Ok(MatchResponse::new(stored, appearances, replay_frames))
}

/// A seat's Shared match response. Every seat sees what each participant selected.
pub(crate) fn shared_match_response(
    store: &mut SqliteMatchStore,
    shared: StoredSharedMatch,
) -> Result<SharedMatchResponse, ProgressionError> {
    let heroes = shared
        .seats
        .iter()
        .filter_map(|seat| Some((seat.side, seat.hero_type?, seat.participant_user_id)));
    let appearances = assignments(store, heroes)?;
    Ok(SharedMatchResponse::new(shared, appearances))
}

fn assignments(
    store: &mut SqliteMatchStore,
    heroes: impl Iterator<Item = (Side, HeroType, Option<i64>)>,
) -> Result<Vec<HeroAppearanceAssignment>, ProgressionError> {
    let progression = ProgressionModule::new(store.connection_mut());
    heroes
        .map(|(side, hero_type, user_id)| {
            let selected = match user_id {
                Some(user_id) => progression.selected_hero_appearance_id(user_id, hero_type)?,
                None => None,
            };
            let (appearance_id, source) = match selected {
                Some(selected) => (selected, HeroAppearanceAssignmentSource::OwnerSelection),
                None => (
                    default_hero_appearance_id(hero_type),
                    HeroAppearanceAssignmentSource::Base,
                ),
            };
            Ok(HeroAppearanceAssignment {
                side,
                hero_type,
                appearance_id,
                source,
            })
        })
        .collect()
}
