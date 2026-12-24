use crate::app_state::SharedState;
use crate::auth_context::*;
use crate::deck_library::{DeckLibrary, SaveDeckRequest, system_deck_response};
use crate::deck_recipe_legality::DeckLegalityPreviewRequest;
use crate::http_errors::*;
use crate::http_types::*;
use crate::identity::IdentityModule;
use crate::loadout_resolution::*;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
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

async fn system_decks() -> impl IntoResponse {
    Json(system_deck_response())
}

async fn list_decks(State(state): State<SharedState>, headers: HeaderMap) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let response = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let mut decks = DeckLibrary::new(store.connection_mut());
        match decks.list_for_user(profile.id) {
            Ok(response) => response,
            Err(error) => return deck_error_response(error),
        }
    };
    Json(response).into_response()
}

async fn create_deck(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<SaveDeckRequest>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let request = default_deck_configuration(request, profile.preferred_hero_type);
    let deck = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        if let Err(error) = validate_deck_configuration(&mut store, profile.id, &request) {
            return progression_error_response(error);
        }
        let mut decks = DeckLibrary::new(store.connection_mut());
        match decks.create_for_user(profile.id, request) {
            Ok(deck) => deck,
            Err(error) => return deck_error_response(error),
        }
    };
    Json(deck).into_response()
}

async fn preview_deck_legality(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<DeckLegalityPreviewRequest>,
) -> impl IntoResponse {
    if let Err(response) = required_profile_from_headers(&state, &headers) {
        return response;
    }

    Json(crate::deck_recipe_legality::preview_requested_cards(
        request.cards,
    ))
    .into_response()
}

async fn load_deck(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(deck_id): Path<i64>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let deck = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let mut decks = DeckLibrary::new(store.connection_mut());
        match decks.load_for_user(profile.id, deck_id) {
            Ok(Some(deck)) => deck,
            Ok(None) => return deck_not_found_response(),
            Err(error) => return deck_error_response(error),
        }
    };
    Json(deck).into_response()
}

async fn load_public_deck(
    State(state): State<SharedState>,
    Path((handle, deck_id)): Path<(String, i64)>,
) -> impl IntoResponse {
    let response = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let owner = {
            let identity = IdentityModule::new(store.connection_mut());
            match identity.public_profile_by_handle(&handle) {
                Ok(Some(owner)) => owner,
                Ok(None) => return deck_not_found_response(),
                Err(error) => return identity_error_response(error),
            }
        };
        let decks = DeckLibrary::new(store.connection_mut());
        let deck = match decks.load_public_for_user(owner.id, deck_id) {
            Ok(Some(deck)) => deck,
            Ok(None) => return deck_not_found_response(),
            Err(error) => return deck_error_response(error),
        };
        PublicDeckRecipeResponse {
            owner: PublicDeckOwnerResponse::from(owner),
            deck,
        }
    };

    Json(response).into_response()
}

async fn update_deck(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(deck_id): Path<i64>,
    Json(request): Json<SaveDeckRequest>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let request = default_deck_configuration(request, profile.preferred_hero_type);
    let deck = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        if let Err(error) = validate_deck_configuration(&mut store, profile.id, &request) {
            return progression_error_response(error);
        }
        let mut decks = DeckLibrary::new(store.connection_mut());
        match decks.update_for_user(profile.id, deck_id, request) {
            Ok(Some(deck)) => deck,
            Ok(None) => return deck_not_found_response(),
            Err(error) => return deck_error_response(error),
        }
    };
    Json(deck).into_response()
}

async fn duplicate_deck(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(deck_id): Path<i64>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let deck = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let mut decks = DeckLibrary::new(store.connection_mut());
        match decks.duplicate_for_user(profile.id, deck_id) {
            Ok(Some(deck)) => deck,
            Ok(None) => return deck_not_found_response(),
            Err(error) => return deck_error_response(error),
        }
    };
    Json(deck).into_response()
}

async fn delete_deck(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(deck_id): Path<i64>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let deleted = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let mut decks = DeckLibrary::new(store.connection_mut());
        match decks.delete_for_user(profile.id, deck_id) {
            Ok(deleted) => deleted,
            Err(error) => return deck_error_response(error),
        }
    };
    if !deleted {
        return deck_not_found_response();
    }
    Json(AuthMessageResponse {
        message: "Deck deleted",
    })
    .into_response()
}
