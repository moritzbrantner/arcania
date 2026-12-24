use super::failure::{ApiFailure, ApiResult};
use super::matches::archive_for_account;
use crate::app_state::SharedState;
use crate::auth_context::required_profile_from_headers;
use crate::http_errors::unauthorized_response;
use crate::http_types::{
    AuthUserResponse, MatchArchiveResponse, UpdatePreferredHeroRequest, UpdateProfileRequest,
};
use crate::identity::{GeneratedAvatar, IdentityModule};
use crate::match_access::MatchAccess;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, patch};
use axum::{Json, Router};

pub(super) fn routes() -> Router<SharedState> {
    Router::new()
        .route("/api/profile", get(load_profile).patch(update_profile))
        .route("/api/profile/preferred-hero", patch(update_preferred_hero))
        .route("/api/profile/matches", get(list_profile_matches))
}

async fn load_profile(
    State(state): State<SharedState>,
    headers: HeaderMap,
) -> ApiResult<AuthUserResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    Ok(Json(profile.into()))
}

async fn update_profile(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<UpdateProfileRequest>,
) -> ApiResult<AuthUserResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let display_name = request.display_name.trim();
    if display_name.is_empty() || display_name.len() > 32 {
        return Err(ApiFailure::new(
            StatusCode::BAD_REQUEST,
            "Display name must be between 1 and 32 characters.",
        ));
    }
    let avatar = GeneratedAvatar {
        symbol: request.avatar.symbol,
        color: request.avatar.color,
    };
    if !avatar.is_available() {
        return Err(ApiFailure::new(
            StatusCode::BAD_REQUEST,
            "Choose a valid generated avatar.",
        ));
    }

    let updated = IdentityModule::new(state.lock_store().connection_mut())
        .update_profile(
            profile.id,
            &request.handle,
            display_name,
            avatar,
            request
                .preferred_hero_type
                .unwrap_or(profile.preferred_hero_type),
            request
                .board_visual_mode
                .unwrap_or(profile.board_visual_mode),
        )?
        .ok_or_else(unauthorized_response)?;
    Ok(Json(updated.into()))
}

async fn update_preferred_hero(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<UpdatePreferredHeroRequest>,
) -> ApiResult<AuthUserResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let updated = IdentityModule::new(state.lock_store().connection_mut())
        .update_preferred_hero(profile.id, request.hero_type)?
        .ok_or_else(unauthorized_response)?;
    Ok(Json(updated.into()))
}

async fn list_profile_matches(
    State(state): State<SharedState>,
    headers: HeaderMap,
) -> ApiResult<MatchArchiveResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let store = state.lock_store();
    let matches = MatchAccess::new(&store).list_profile_matches(profile.id)?;
    Ok(Json(archive_for_account(&store, matches, profile.id)?))
}
