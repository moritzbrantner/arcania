use super::failure::ApiResult;
use crate::app_state::SharedState;
use crate::auth_context::required_profile_from_headers;
use crate::deck_library::{
    DeckLibrary, DeckListResponse, DeckRecipeSummary, SaveDeckRequest, SystemDeckListResponse,
    system_deck_response,
};
use crate::deck_recipe_legality::{
    DeckLegality, DeckLegalityPreviewRequest, preview_requested_cards,
};
use crate::http_errors::deck_not_found_response;
use crate::http_types::{AuthMessageResponse, PublicDeckRecipeResponse};
use crate::identity::IdentityModule;
use crate::loadout_resolution::{default_deck_configuration, validate_deck_configuration};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::routing::{get, post};
use axum::{Json, Router};

pub(super) fn routes() -> Router<SharedState> {
    Router::new()
        .route("/api/system-decks", get(system_decks))
        .route("/api/users/{handle}/decks/{deck_id}", get(load_public_deck))
        .route("/api/decks", get(list_decks).post(create_deck))
        .route("/api/decks/legality-preview", post(preview_deck_legality))
        .route(
            "/api/decks/{deck_id}",
            get(load_deck).patch(update_deck).delete(delete_deck),
        )
        .route("/api/decks/{deck_id}/duplicate", post(duplicate_deck))
}

async fn system_decks() -> Json<SystemDeckListResponse> {
    Json(system_deck_response())
}

async fn list_decks(
    State(state): State<SharedState>,
    headers: HeaderMap,
) -> ApiResult<DeckListResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let decks = DeckLibrary::new(state.lock_store().connection_mut()).list_for_user(profile.id)?;
    Ok(Json(decks))
}

async fn create_deck(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<SaveDeckRequest>,
) -> ApiResult<DeckRecipeSummary> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let request = default_deck_configuration(request, profile.preferred_hero_type);
    let mut store = state.lock_store();
    validate_deck_configuration(&mut store, profile.id, &request)?;
    let deck = DeckLibrary::new(store.connection_mut()).create_for_user(profile.id, request)?;
    Ok(Json(deck))
}

async fn preview_deck_legality(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<DeckLegalityPreviewRequest>,
) -> ApiResult<DeckLegality> {
    required_profile_from_headers(&state, &headers)?;
    Ok(Json(preview_requested_cards(request.cards)))
}

async fn load_deck(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(deck_id): Path<i64>,
) -> ApiResult<DeckRecipeSummary> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let deck = DeckLibrary::new(state.lock_store().connection_mut())
        .load_for_user(profile.id, deck_id)?
        .ok_or_else(deck_not_found_response)?;
    Ok(Json(deck))
}

async fn load_public_deck(
    State(state): State<SharedState>,
    Path((handle, deck_id)): Path<(String, i64)>,
) -> ApiResult<PublicDeckRecipeResponse> {
    let mut store = state.lock_store();
    let owner = IdentityModule::new(store.connection_mut())
        .public_profile_by_handle(&handle)?
        .ok_or_else(deck_not_found_response)?;
    let deck = DeckLibrary::new(store.connection_mut())
        .load_public_for_user(owner.id, deck_id)?
        .ok_or_else(deck_not_found_response)?;
    Ok(Json(PublicDeckRecipeResponse {
        owner: owner.into(),
        deck,
    }))
}

async fn update_deck(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(deck_id): Path<i64>,
    Json(request): Json<SaveDeckRequest>,
) -> ApiResult<DeckRecipeSummary> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let request = default_deck_configuration(request, profile.preferred_hero_type);
    let mut store = state.lock_store();
    validate_deck_configuration(&mut store, profile.id, &request)?;
    let deck = DeckLibrary::new(store.connection_mut())
        .update_for_user(profile.id, deck_id, request)?
        .ok_or_else(deck_not_found_response)?;
    Ok(Json(deck))
}

async fn duplicate_deck(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(deck_id): Path<i64>,
) -> ApiResult<DeckRecipeSummary> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let deck = DeckLibrary::new(state.lock_store().connection_mut())
        .duplicate_for_user(profile.id, deck_id)?
        .ok_or_else(deck_not_found_response)?;
    Ok(Json(deck))
}

async fn delete_deck(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(deck_id): Path<i64>,
) -> ApiResult<AuthMessageResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let deleted = DeckLibrary::new(state.lock_store().connection_mut())
        .delete_for_user(profile.id, deck_id)?;
    if !deleted {
        return Err(deck_not_found_response().into());
    }
    Ok(Json(AuthMessageResponse {
        message: "Deck deleted",
    }))
}
