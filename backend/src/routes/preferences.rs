use crate::app_state::SharedState;
use crate::auth_context::*;
use crate::http_errors::*;
use crate::preferences::{PreferencesModule, UpdatePreferencesRequest};
use axum::extract::State;
use axum::http::HeaderMap;
use axum::response::IntoResponse;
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
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let preferences = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let preferences = PreferencesModule::new(store.connection_mut());
        match preferences.load_for_user(profile.id) {
            Ok(preferences) => preferences,
            Err(error) => return preferences_error_response(error),
        }
    };
    Json(preferences).into_response()
}

async fn update_preferences(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<UpdatePreferencesRequest>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let preferences = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let mut preferences = PreferencesModule::new(store.connection_mut());
        match preferences.update_for_user(profile.id, request) {
            Ok(preferences) => preferences,
            Err(error) => return preferences_error_response(error),
        }
    };
    Json(preferences).into_response()
}
