use crate::app_state::SharedState;
use crate::auth_context::*;
use crate::http_errors::*;
use crate::match_session::HeroType;
use crate::progression::{
    ProgressionError, ProgressionModule, ProgressionResponse, SaveRuneLoadoutRequest,
};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::routing::{get, patch, post};
use axum::{Json, Router};

pub(super) fn routes() -> Router<SharedState> {
    Router::new()
        .route("/api/progression", get(load_progression))
        .route(
            "/api/progression/heroes/{hero_type}/skills/{node_id}",
            post(unlock_progression_skill),
        )
        .route(
            "/api/progression/heroes/{hero_type}/respec",
            post(respec_progression_hero),
        )
        .route(
            "/api/progression/heroes/{hero_type}/loadout",
            patch(save_progression_loadout),
        )
}

async fn load_progression(
    State(state): State<SharedState>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let response = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let mut progression = ProgressionModule::new(store.connection_mut());
        match progression.load_for_user(profile.id) {
            Ok(response) => response,
            Err(error) => return progression_error_response(error),
        }
    };
    Json(response).into_response()
}

async fn unlock_progression_skill(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path((hero_type, node_id)): Path<(HeroType, String)>,
) -> impl IntoResponse {
    mutate_progression(&state, &headers, |progression, user_id| {
        progression.unlock_skill(user_id, hero_type, &node_id)
    })
}

async fn respec_progression_hero(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(hero_type): Path<HeroType>,
) -> impl IntoResponse {
    mutate_progression(&state, &headers, |progression, user_id| {
        progression.respec_hero(user_id, hero_type)
    })
}

async fn save_progression_loadout(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(hero_type): Path<HeroType>,
    Json(request): Json<SaveRuneLoadoutRequest>,
) -> impl IntoResponse {
    mutate_progression(&state, &headers, |progression, user_id| {
        progression.save_rune_loadout(user_id, hero_type, request)
    })
}

fn mutate_progression(
    state: &SharedState,
    headers: &HeaderMap,
    mutate: impl FnOnce(
        &mut ProgressionModule<'_>,
        i64,
    ) -> Result<ProgressionResponse, ProgressionError>,
) -> axum::response::Response {
    let profile = match required_profile_from_headers(state, headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let response = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let mut progression = ProgressionModule::new(store.connection_mut());
        match mutate(&mut progression, profile.id) {
            Ok(response) => response,
            Err(error) => return progression_error_response(error),
        }
    };
    Json(response).into_response()
}
