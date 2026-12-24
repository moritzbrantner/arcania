use super::failure::ApiResult;
use crate::app_state::SharedState;
use crate::auth_context::required_profile_from_headers;
use crate::preferences::{AccountPreferences, PreferencesModule, UpdatePreferencesRequest};
use axum::extract::State;
use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Json, Router};

pub(super) fn routes() -> Router<SharedState> {
    Router::new().route(
        "/api/preferences",
        get(load_preferences).patch(update_preferences),
    )
}

async fn load_preferences(
    State(state): State<SharedState>,
    headers: HeaderMap,
) -> ApiResult<AccountPreferences> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let preferences =
        PreferencesModule::new(state.lock_store().connection_mut()).load_for_user(profile.id)?;
    Ok(Json(preferences))
}

async fn update_preferences(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<UpdatePreferencesRequest>,
) -> ApiResult<AccountPreferences> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let preferences = PreferencesModule::new(state.lock_store().connection_mut())
        .update_for_user(profile.id, request)?;
    Ok(Json(preferences))
}
