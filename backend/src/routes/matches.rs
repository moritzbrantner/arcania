use crate::app_state::SharedState;
use crate::auth_context::*;
use crate::http_errors::*;
use crate::http_types::*;
use crate::loadout_resolution::*;
use crate::match_access::{Actor, MatchAccess};
use crate::match_commands::MatchCommands;
use crate::match_session::MatchActionRequest;
use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};

pub(super) fn routes() -> Router<SharedState> {
    Router::new()
        .route("/api/matches", get(list_matches).post(create_match))
        .route("/api/matches/{match_id}", get(load_match))
        .route("/api/matches/{match_id}/actions", post(apply_match_action))
}

async fn list_matches(State(state): State<SharedState>, headers: HeaderMap) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let matches = {
        let store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        match store.list_replayable_matches_for_user(profile.id) {
            Ok(matches) => {
                let mut summaries = Vec::with_capacity(matches.len());
                for summary in matches {
                    let context = match store.viewer_context_for_user(&summary.id, profile.id) {
                        Ok(context) => context,
                        Err(error) => return store_error_response(error),
                    };
                    let (team, deck_name) = context.unwrap_or((
                        crate::match_session::Team::Player,
                        summary.player_deck_name.clone(),
                    ));
                    summaries.push(MatchSummary::for_viewer(summary, team, deck_name));
                }
                summaries
            }
            Err(error) => return store_error_response(error),
        }
    };

    Json(MatchArchiveResponse { matches }).into_response()
}

async fn create_match(
    State(state): State<SharedState>,
    headers: HeaderMap,
    body: Bytes,
) -> impl IntoResponse {
    let profile = match optional_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let request = if body.is_empty() || body.iter().all(|byte| byte.is_ascii_whitespace()) {
        CreateMatchRequest {
            hero_type: None,
            player_deck: None,
            player_deck_id: None,
            ai_opponent: None,
            rune_ids: None,
            format: None,
        }
    } else {
        match serde_json::from_slice::<CreateMatchRequest>(&body) {
            Ok(request) => request,
            Err(error) => {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(ApiError {
                        message: format!("Invalid match request: {error}"),
                    }),
                )
                    .into_response();
            }
        }
    };

    let created = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let loadouts = match resolve_solo_match_loadouts(
            &mut store,
            SoloMatchLoadoutRequest {
                user_id: profile.as_ref().map(|profile| profile.id),
                preferred_hero_type: profile
                    .as_ref()
                    .map(|profile| profile.preferred_hero_type)
                    .unwrap_or_default(),
                requested_hero_type: request.hero_type,
                player_deck: request.player_deck,
                legacy_player_deck_id: request.player_deck_id,
                ai_opponent: request.ai_opponent,
                requested_rune_ids: request.rune_ids,
            },
        ) {
            Ok(loadouts) => loadouts,
            Err(error) => return loadout_resolution_error_response(error),
        };
        let result = store.create_match_for_user_with_decks(
            loadouts.player.hero_type,
            loadouts.opponent.hero_type,
            loadouts.player.cards,
            loadouts.opponent.cards,
            loadouts.player.progression,
            loadouts.opponent.progression,
            loadouts.player.deck_recipe.name,
            profile.as_ref().map(|profile| profile.id),
        );
        match result {
            Ok(created) => created,
            Err(error) => return store_error_response(error),
        }
    };

    Json(MatchResponse::from(created)).into_response()
}

async fn load_match(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(match_id): Path<String>,
) -> impl IntoResponse {
    let profile = match optional_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let loaded = {
        let store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let loaded = match store.load_match(&match_id) {
            Ok(Some(loaded)) => loaded,
            Ok(None) => {
                return match_not_found_response(&match_id);
            }
            Err(error) => return store_error_response(error),
        };
        let actor = Actor::from(profile.as_ref());
        if !MatchAccess::new(&store).can_load_match(&actor, &match_id) {
            return match_not_found_response(&match_id);
        }
        loaded
    };

    Json(MatchResponse::from(loaded)).into_response()
}

async fn apply_match_action(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(match_id): Path<String>,
    Json(request): Json<MatchActionRequest>,
) -> impl IntoResponse {
    let profile = match optional_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let applied = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let actor = Actor::from(profile.as_ref());
        match MatchCommands::new(&mut store).apply_solo_action(actor, &match_id, request) {
            Ok(applied) => applied,
            Err(error) => return match_command_error_response(error, &match_id),
        }
    };

    Json(MatchResponse::from_stored_with_replay_frames(
        applied.stored_match,
        applied.replay_frames,
    ))
    .into_response()
}
