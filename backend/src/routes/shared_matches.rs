use crate::app_state::SharedState;
use crate::auth_context::*;
use crate::http_errors::*;
use crate::http_types::*;
use crate::match_store::SharedMatchFormat;
use crate::shared_match_lifecycle::{SharedLifecycleError, SharedMatchLifecycle, SharedSeatJoin};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};

pub(super) fn routes() -> Router<SharedState> {
    Router::new()
        .route("/api/shared-matches", post(create_shared_match))
        .route(
            "/api/shared-matches/{match_id}/seats/{seat_token}",
            get(load_shared_match),
        )
        .route(
            "/api/shared-matches/{match_id}/seats/{seat_token}/join",
            post(join_shared_match),
        )
}

async fn create_shared_match(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<CreateMatchRequest>,
) -> impl IntoResponse {
    let profile = match optional_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let format = match request.format {
        Some(SharedMatchFormatRequest::TwoVTwo) => SharedMatchFormat::TwoVTwo,
        Some(SharedMatchFormatRequest::Duel) | None => SharedMatchFormat::Duel,
    };
    match SharedMatchLifecycle::new(state)
        .create(profile.as_ref().map(|profile| profile.id), format)
    {
        Ok(created) => Json(CreateSharedMatchResponse::from(created)).into_response(),
        Err(error) => store_error_response(error),
    }
}

async fn load_shared_match(
    State(state): State<SharedState>,
    Path((match_id, seat_token)): Path<(String, String)>,
) -> impl IntoResponse {
    match SharedMatchLifecycle::new(state).open_seat(&match_id, &seat_token) {
        Ok(shared) => Json(SharedMatchResponse::from(shared)).into_response(),
        Err(error) => shared_lifecycle_error_response(error),
    }
}

async fn join_shared_match(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path((match_id, seat_token)): Path<(String, String)>,
    Json(request): Json<JoinSharedMatchRequest>,
) -> impl IntoResponse {
    let profile = match optional_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    match SharedMatchLifecycle::new(state).join(SharedSeatJoin {
        match_id: &match_id,
        seat_token: &seat_token,
        user_id: profile.as_ref().map(|profile| profile.id),
        hero_type: request.hero_type,
        deck_choice: request.deck_choice,
        legacy_deck_id: request.deck_recipe_id,
        requested_rune_ids: request.rune_ids,
    }) {
        Ok(shared) => Json(SharedMatchResponse::from(shared)).into_response(),
        Err(error) => shared_lifecycle_error_response(error),
    }
}

fn shared_lifecycle_error_response(error: SharedLifecycleError) -> axum::response::Response {
    match error {
        SharedLifecycleError::NotFound => shared_not_found_response(),
        SharedLifecycleError::Store(error) => store_error_response(error),
        SharedLifecycleError::Loadout(error) => loadout_resolution_error_response(error),
    }
}
