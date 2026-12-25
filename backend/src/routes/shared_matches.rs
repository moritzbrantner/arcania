use super::failure::ApiResult;
use crate::app_state::SharedState;
use crate::auth_context::optional_profile_from_headers;
use crate::hero_appearances::shared_match_response;
use crate::http_types::{
    CreateMatchRequest, CreateSharedMatchResponse, JoinSharedMatchRequest,
    SharedMatchFormatRequest, SharedMatchResponse,
};
use crate::match_store::SharedMatchFormat;
use crate::shared_match_lifecycle::{SharedMatchLifecycle, SharedSeatJoin};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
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
) -> ApiResult<CreateSharedMatchResponse> {
    let profile = optional_profile_from_headers(&state, &headers)?;
    let format = match request.format {
        Some(SharedMatchFormatRequest::TwoVTwo) => SharedMatchFormat::TwoVTwo,
        Some(SharedMatchFormatRequest::Duel) | None => SharedMatchFormat::Duel,
    };
    let created =
        SharedMatchLifecycle::new(state).create(profile.map(|profile| profile.id), format)?;
    Ok(Json(created.into()))
}

async fn load_shared_match(
    State(state): State<SharedState>,
    Path((match_id, seat_token)): Path<(String, String)>,
) -> ApiResult<SharedMatchResponse> {
    let shared = SharedMatchLifecycle::new(state.clone()).open_seat(&match_id, &seat_token)?;
    Ok(Json(shared_match_response(
        &mut state.lock_store(),
        shared,
    )?))
}

async fn join_shared_match(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path((match_id, seat_token)): Path<(String, String)>,
    Json(request): Json<JoinSharedMatchRequest>,
) -> ApiResult<SharedMatchResponse> {
    let profile = optional_profile_from_headers(&state, &headers)?;
    let shared = SharedMatchLifecycle::new(state.clone()).join(SharedSeatJoin {
        match_id: &match_id,
        seat_token: &seat_token,
        user_id: profile.map(|profile| profile.id),
        hero_type: request.hero_type,
        deck_choice: request.deck_choice,
        legacy_deck_id: request.deck_recipe_id,
        requested_rune_ids: request.rune_ids,
    })?;
    Ok(Json(shared_match_response(
        &mut state.lock_store(),
        shared,
    )?))
}
