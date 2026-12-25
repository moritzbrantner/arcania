use super::failure::{ApiFailure, ApiResult};
use crate::app_state::SharedState;
use crate::auth_context::{optional_profile_from_headers, required_profile_from_headers};
use crate::hero_appearances::solo_match_response;
use crate::http_errors::{match_command_error_response, match_not_found_response};
use crate::http_types::{CreateMatchRequest, MatchArchiveResponse, MatchResponse, MatchSummary};
use crate::loadout_resolution::{SoloMatchLoadoutRequest, resolve_solo_match_loadouts};
use crate::match_access::{Actor, MatchAccess};
use crate::match_commands::MatchCommands;
use crate::match_session::{MatchActionRequest, Team};
use crate::match_store::{MatchStoreError, SqliteMatchStore, StoredMatchSummary};
use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};

pub(super) fn routes() -> Router<SharedState> {
    Router::new()
        .route("/api/matches", get(list_matches).post(create_match))
        .route("/api/matches/{match_id}", get(load_match))
        .route("/api/matches/{match_id}/actions", post(apply_match_action))
}

async fn list_matches(
    State(state): State<SharedState>,
    headers: HeaderMap,
) -> ApiResult<MatchArchiveResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let store = state.lock_store();
    let matches = store.list_replayable_matches_for_user(profile.id)?;
    Ok(Json(archive_for_account(&store, matches, profile.id)?))
}

/// The matches as the Account played them: from its own team, under its own deck name.
pub(super) fn archive_for_account(
    store: &SqliteMatchStore,
    matches: Vec<StoredMatchSummary>,
    user_id: i64,
) -> Result<MatchArchiveResponse, MatchStoreError> {
    let matches = matches
        .into_iter()
        .map(|summary| {
            let (team, deck_name) = store
                .viewer_context_for_user(&summary.id, user_id)?
                .unwrap_or_else(|| (Team::Player, summary.player_deck_name.clone()));
            Ok(MatchSummary::for_viewer(summary, team, deck_name))
        })
        .collect::<Result<_, MatchStoreError>>()?;
    Ok(MatchArchiveResponse { matches })
}

async fn create_match(
    State(state): State<SharedState>,
    headers: HeaderMap,
    body: Bytes,
) -> ApiResult<MatchResponse> {
    let profile = optional_profile_from_headers(&state, &headers)?;
    let request = if body.iter().all(u8::is_ascii_whitespace) {
        CreateMatchRequest::default()
    } else {
        serde_json::from_slice(&body).map_err(|error| {
            ApiFailure::new(
                StatusCode::BAD_REQUEST,
                format!("Invalid match request: {error}"),
            )
        })?
    };

    let mut store = state.lock_store();
    let loadouts = resolve_solo_match_loadouts(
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
    )?;
    let created = store.create_match_for_user_with_decks(
        loadouts.player.hero_type,
        loadouts.opponent.hero_type,
        loadouts.player.cards,
        loadouts.opponent.cards,
        loadouts.player.progression,
        loadouts.opponent.progression,
        loadouts.player.deck_recipe.name,
        profile.as_ref().map(|profile| profile.id),
    )?;
    let owner_user_id = profile.map(|profile| profile.id);
    Ok(Json(solo_match_response(
        &mut store,
        created,
        owner_user_id,
        &[],
    )?))
}

async fn load_match(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(match_id): Path<String>,
) -> ApiResult<MatchResponse> {
    let profile = optional_profile_from_headers(&state, &headers)?;
    let mut store = state.lock_store();
    let loaded = store
        .load_match(&match_id)?
        .ok_or_else(|| match_not_found_response(&match_id))?;
    let actor = Actor::from(profile.as_ref());
    if !MatchAccess::new(&store).can_load_match(&actor, &match_id) {
        return Err(match_not_found_response(&match_id).into());
    }
    let owner_user_id = store.solo_match_owner_user_id(&match_id)?.flatten();
    Ok(Json(solo_match_response(
        &mut store,
        loaded,
        owner_user_id,
        &[],
    )?))
}

async fn apply_match_action(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(match_id): Path<String>,
    Json(request): Json<MatchActionRequest>,
) -> ApiResult<MatchResponse> {
    let profile = optional_profile_from_headers(&state, &headers)?;
    let actor = Actor::from(profile.as_ref());
    let mut store = state.lock_store();
    let applied = MatchCommands::new(&mut store)
        .apply_solo_action(actor, &match_id, request)
        .map_err(|error| match_command_error_response(error, &match_id))?;
    let owner_user_id = store.solo_match_owner_user_id(&match_id)?.flatten();
    Ok(Json(solo_match_response(
        &mut store,
        applied.stored_match,
        owner_user_id,
        &applied.replay_frames,
    )?))
}
