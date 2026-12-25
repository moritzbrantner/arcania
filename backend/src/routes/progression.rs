use super::failure::ApiResult;
use crate::app_state::SharedState;
use crate::auth_context::required_profile_from_headers;
use crate::match_session::HeroType;
use crate::progression::{
    ProgressionModule, ProgressionResponse, SaveHeroAppearanceRequest, SaveRuneLoadoutRequest,
};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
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
        .route(
            "/api/progression/heroes/{hero_type}/appearance",
            post(save_progression_appearance),
        )
}

async fn load_progression(
    State(state): State<SharedState>,
    headers: HeaderMap,
) -> ApiResult<ProgressionResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let progression =
        ProgressionModule::new(state.lock_store().connection_mut()).load_for_user(profile.id)?;
    Ok(Json(progression))
}

async fn unlock_progression_skill(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path((hero_type, node_id)): Path<(HeroType, String)>,
) -> ApiResult<ProgressionResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let progression = ProgressionModule::new(state.lock_store().connection_mut())
        .unlock_skill(profile.id, hero_type, &node_id)?;
    Ok(Json(progression))
}

async fn respec_progression_hero(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(hero_type): Path<HeroType>,
) -> ApiResult<ProgressionResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let progression = ProgressionModule::new(state.lock_store().connection_mut())
        .respec_hero(profile.id, hero_type)?;
    Ok(Json(progression))
}

async fn save_progression_loadout(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(hero_type): Path<HeroType>,
    Json(request): Json<SaveRuneLoadoutRequest>,
) -> ApiResult<ProgressionResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let progression = ProgressionModule::new(state.lock_store().connection_mut())
        .save_rune_loadout(profile.id, hero_type, request)?;
    Ok(Json(progression))
}

async fn save_progression_appearance(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(hero_type): Path<HeroType>,
    Json(request): Json<SaveHeroAppearanceRequest>,
) -> ApiResult<ProgressionResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let progression = ProgressionModule::new(state.lock_store().connection_mut())
        .save_hero_appearance_selection(profile.id, hero_type, request)?;
    Ok(Json(progression))
}
