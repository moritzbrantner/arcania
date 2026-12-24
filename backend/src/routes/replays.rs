use super::failure::{ApiFailure, ApiResult};
use crate::app_state::SharedState;
use crate::auth_context::optional_profile_from_headers;
use crate::http_errors::{match_summary_not_found_response, replay_not_found_response};
use crate::http_types::{
    MatchReplayResponse, MatchSummary, MatchSummaryResponse, MatchSummaryViewer,
    ReplayFrameResponse, ViewerResult,
};
use crate::match_access::Actor;
use crate::match_session::{Side, Team};
use crate::replay_reads::{MatchSummaryRead, ReplayRead, ReplayReadError, ReplayReads};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::response::Response;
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
) -> ApiResult<MatchReplayResponse> {
    let profile = optional_profile_from_headers(&state, &headers)?;
    replay_for_actor(&state, &Actor::from(profile.as_ref()), &match_id)
}

async fn load_match_summary(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(match_id): Path<String>,
) -> ApiResult<MatchSummaryResponse> {
    let profile = optional_profile_from_headers(&state, &headers)?;
    summary_for_actor(&state, &Actor::from(profile.as_ref()), &match_id)
}

async fn load_shared_replay(
    State(state): State<SharedState>,
    Path((match_id, seat_token)): Path<(String, String)>,
) -> ApiResult<MatchReplayResponse> {
    let actor = Actor::Seat {
        match_id: match_id.clone(),
        seat_token,
    };
    replay_for_actor(&state, &actor, &match_id)
}

async fn load_shared_match_summary(
    State(state): State<SharedState>,
    Path((match_id, seat_token)): Path<(String, String)>,
) -> ApiResult<MatchSummaryResponse> {
    let actor = Actor::Seat {
        match_id: match_id.clone(),
        seat_token,
    };
    summary_for_actor(&state, &actor, &match_id)
}

fn replay_for_actor(
    state: &SharedState,
    actor: &Actor,
    match_id: &str,
) -> ApiResult<MatchReplayResponse> {
    let read = ReplayReads::new(&mut state.lock_store()).replay(actor, match_id);
    let ReplayRead { replay, visibility } =
        read.map_err(|error| read_failure(error, || replay_not_found_response(match_id)))?;
    let match_id = replay.summary.id.clone();
    let deck_name = replay.summary.player_deck_name.clone();
    let summary = MatchSummary::for_viewer(replay.summary, Team::Player, deck_name);
    let frames = replay
        .frames
        .into_iter()
        .map(|frame| ReplayFrameResponse::from_stored(frame, visibility))
        .collect();
    Ok(Json(MatchReplayResponse {
        match_id,
        visibility,
        summary,
        frames,
    }))
}

fn summary_for_actor(
    state: &SharedState,
    actor: &Actor,
    match_id: &str,
) -> ApiResult<MatchSummaryResponse> {
    let read = ReplayReads::new(&mut state.lock_store()).summary(actor, match_id);
    let MatchSummaryRead {
        summary,
        viewer_side,
        viewer_deck_name,
        reward,
    } = read.map_err(|error| read_failure(error, || match_summary_not_found_response(match_id)))?;
    let viewer = MatchSummaryViewer {
        side: viewer_side,
        result: viewer_result(viewer_side, summary.state.winner),
    };
    let viewer_team = viewer_side.map_or(Team::Player, Side::team);
    Ok(Json(MatchSummaryResponse {
        match_id: summary.id.clone(),
        summary: MatchSummary::for_viewer(summary, viewer_team, viewer_deck_name),
        viewer,
        reward,
    }))
}

fn read_failure(error: ReplayReadError, not_found: impl FnOnce() -> Response) -> ApiFailure {
    match error {
        ReplayReadError::NotFound => not_found().into(),
        ReplayReadError::Store(error) => error.into(),
        ReplayReadError::Progression(error) => error.into(),
    }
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
