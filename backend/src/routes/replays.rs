use crate::app_state::SharedState;
use crate::auth_context::*;
use crate::http_errors::*;
use crate::http_types::*;
use crate::match_access::Actor;
use crate::match_session::Side;
use crate::replay_reads::{MatchSummaryRead, ReplayRead, ReplayReadError, ReplayReads};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};

pub(super) fn routes() -> Router<SharedState> {
    Router::new()
        .route("/api/matches/{match_id}/summary", get(load_match_summary))
        .route("/api/matches/{match_id}/replay", get(load_replay))
        .route(
            "/api/shared-matches/{match_id}/seats/{seat_token}/summary",
            get(load_shared_match_summary),
        )
        .route(
            "/api/shared-matches/{match_id}/seats/{seat_token}/replay",
            get(load_shared_replay),
        )
}

async fn load_replay(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(match_id): Path<String>,
) -> impl IntoResponse {
    let profile = match optional_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let actor = Actor::from(profile.as_ref());
    replay_read_response(&state, &actor, &match_id)
}

async fn load_match_summary(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(match_id): Path<String>,
) -> impl IntoResponse {
    let profile = match optional_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let actor = Actor::from(profile.as_ref());
    match_summary_read_response(&state, &actor, &match_id)
}

async fn load_shared_replay(
    State(state): State<SharedState>,
    Path((match_id, seat_token)): Path<(String, String)>,
) -> impl IntoResponse {
    let actor = Actor::Seat {
        match_id: match_id.clone(),
        seat_token,
    };
    replay_read_response(&state, &actor, &match_id)
}

async fn load_shared_match_summary(
    State(state): State<SharedState>,
    Path((match_id, seat_token)): Path<(String, String)>,
) -> impl IntoResponse {
    let actor = Actor::Seat {
        match_id: match_id.clone(),
        seat_token,
    };
    match_summary_read_response(&state, &actor, &match_id)
}

fn replay_read_response(
    state: &SharedState,
    actor: &Actor,
    match_id: &str,
) -> axum::response::Response {
    let read = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        ReplayReads::new(&mut store).replay(actor, match_id)
    };
    let ReplayRead { replay, visibility } = match read {
        Ok(read) => read,
        Err(ReplayReadError::NotFound) => return replay_not_found_response(match_id),
        Err(ReplayReadError::Store(error)) => return store_error_response(error),
        Err(ReplayReadError::Progression(error)) => return progression_error_response(error),
    };
    let match_id = replay.summary.id.clone();
    let summary = MatchSummary::for_viewer(
        replay.summary.clone(),
        crate::match_session::Team::Player,
        replay.summary.player_deck_name.clone(),
    );
    let frames = replay
        .frames
        .into_iter()
        .map(|frame| ReplayFrameResponse::from_stored(frame, visibility))
        .collect();

    Json(MatchReplayResponse {
        match_id,
        visibility,
        summary,
        frames,
    })
    .into_response()
}

fn match_summary_read_response(
    state: &SharedState,
    actor: &Actor,
    match_id: &str,
) -> axum::response::Response {
    let read = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        ReplayReads::new(&mut store).summary(actor, match_id)
    };
    let MatchSummaryRead {
        summary,
        viewer_side,
        viewer_deck_name,
        reward,
    } = match read {
        Ok(read) => read,
        Err(ReplayReadError::NotFound) => return match_summary_not_found_response(match_id),
        Err(ReplayReadError::Store(error)) => return store_error_response(error),
        Err(ReplayReadError::Progression(error)) => return progression_error_response(error),
    };
    let viewer = MatchSummaryViewer {
        side: viewer_side,
        result: viewer_result(viewer_side, summary.state.winner),
    };
    let match_id = summary.id.clone();
    Json(MatchSummaryResponse {
        match_id,
        summary: MatchSummary::for_viewer(
            summary,
            viewer_side
                .map(|side| side.team())
                .unwrap_or(crate::match_session::Team::Player),
            viewer_deck_name,
        ),
        viewer,
        reward,
    })
    .into_response()
}

fn viewer_result(viewer_side: Option<Side>, winner: Option<Side>) -> ViewerResult {
    match (viewer_side, winner) {
        (Some(viewer_side), Some(winner)) if viewer_side.team() == winner.team() => {
            ViewerResult::Victory
        }
        (Some(_), Some(_)) => ViewerResult::Defeat,
        _ => ViewerResult::Spectator,
    }
}
