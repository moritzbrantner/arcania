use crate::app_state::{AppState, SharedState};
use crate::auth_context::*;
use crate::card_catalog::{CatalogResponse, starter_catalog};
use crate::card_workshop::evidence::CardEvidenceRequest;
use crate::card_workshop::scenarios::CardDraftScenarioRequest;
use crate::card_workshop::{
    CardWorkshop, CreateCardDraftRequest, PublishCardDraftRequest, UpdateCardDraftRequest,
};
use crate::http_errors::*;
use crate::http_types::*;
use crate::match_store::SqliteMatchStore;
use crate::shared_match_lifecycle::{
    SHARED_SEAT_CHECK_INTERVAL, SharedMatchLifecycle, unix_timestamp,
};
use axum::body::Bytes;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path, State};
use axum::http::{HeaderMap, Method, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, patch, post};
use axum::{Json, Router};
use futures_util::StreamExt;
use std::sync::Arc;
use tokio::time::{self, Instant};
use tower_http::cors::{Any, CorsLayer};
use tower_http::services::{ServeDir, ServeFile};

mod auth;
mod decks;
#[cfg(debug_assertions)]
mod dev_scenarios;
mod matches;
mod preferences;
mod profile;
mod progression;
mod replays;
mod shared_matches;

pub fn create_app(store: SqliteMatchStore) -> Router {
    let state = Arc::new(AppState::new(store));
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::GET, Method::POST, Method::PATCH, Method::DELETE])
        .allow_headers(Any);

    let static_files = ServeDir::new("frontend/dist")
        .not_found_service(ServeFile::new("frontend/dist/index.html"));

    let router = Router::new()
        .route("/api/health", get(health))
        .route("/api/catalog/cards", get(catalog_cards))
        .route(
            "/api/card-drafts",
            get(list_card_drafts).post(create_card_draft),
        )
        .route(
            "/api/card-drafts/{draft_id}",
            get(load_card_draft)
                .patch(update_card_draft)
                .delete(delete_card_draft),
        )
        .route(
            "/api/card-drafts/{draft_id}/publish",
            post(publish_card_draft),
        )
        .route(
            "/api/card-drafts/{draft_id}/scenarios/run",
            post(run_card_draft_scenario),
        )
        .route(
            "/api/card-definitions/preview",
            post(preview_card_definition),
        )
        .route("/api/card-revisions/{card_id}", get(card_revision_history))
        .route(
            "/api/card-artwork",
            get(card_artwork_library).post(upload_card_artwork),
        )
        .route("/api/card-artwork/{asset_id}", get(card_artwork_image))
        .route(
            "/api/card-artwork-identities",
            post(create_card_artwork_identity),
        )
        .route(
            "/api/card-artwork-identities/{identity_id}",
            patch(update_card_artwork_identity),
        )
        .route("/api/card-evidence/run", post(run_card_evidence))
        .route(
            "/api/card-transfers/{cardId}/{revision}",
            get(export_card_revision),
        )
        .route("/api/card-transfers/preview", post(preview_card_transfer))
        .route("/api/card-transfers/import", post(import_card_transfer))
        .route(
            "/api/card-pack-transfers/{packId}/{version}",
            get(export_card_pack),
        )
        .route("/api/card-pack-transfers/import", post(import_card_pack))
        .route("/api/card-pack-transfers/preview", post(preview_card_pack))
        .route(
            "/api/card-revisions/{card_id}/{revision}/fork",
            post(fork_card_revision),
        )
        .route(
            "/api/shared-matches/{match_id}/seats/{seat_token}/ws",
            get(shared_match_ws),
        )
        .merge(auth::routes())
        .merge(decks::routes())
        .merge(matches::routes())
        .merge(preferences::routes())
        .merge(profile::routes())
        .merge(progression::routes())
        .merge(replays::routes())
        .merge(shared_matches::routes());

    #[cfg(debug_assertions)]
    let router = router.merge(dev_scenarios::routes());

    router
        .layer(cors)
        .fallback_service(static_files)
        .with_state(state)
}

async fn health() -> &'static str {
    "ok"
}

async fn catalog_cards() -> impl IntoResponse {
    Json(CatalogResponse {
        cards: starter_catalog(),
    })
}

async fn list_card_drafts(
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
        let workshop = CardWorkshop::new(store.connection_mut());
        match workshop.list_drafts_for_user(profile.id) {
            Ok(response) => response,
            Err(error) => return card_workshop_error_response(error),
        }
    };
    Json(response).into_response()
}

async fn create_card_draft(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<CreateCardDraftRequest>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let draft = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let mut workshop = CardWorkshop::new(store.connection_mut());
        match workshop.create_draft_for_user(profile.id, request) {
            Ok(draft) => draft,
            Err(error) => return card_workshop_error_response(error),
        }
    };
    Json(draft).into_response()
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CardDefinitionPreviewRequest {
    definition: rune_lanes_core::CardDefinition,
}

/// Read-only: core validation and mechanical text for an unsaved definition.
async fn preview_card_definition(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<CardDefinitionPreviewRequest>,
) -> impl IntoResponse {
    if let Err(response) = required_profile_from_headers(&state, &headers) {
        return response;
    }
    Json(request.definition.preview()).into_response()
}

async fn load_card_draft(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(draft_id): Path<i64>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let draft = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let workshop = CardWorkshop::new(store.connection_mut());
        match workshop.load_draft_for_user(profile.id, draft_id) {
            Ok(Some(draft)) => draft,
            Ok(None) => {
                return card_workshop_error_response(
                    crate::card_workshop::CardWorkshopError::NotFound,
                );
            }
            Err(error) => return card_workshop_error_response(error),
        }
    };
    Json(draft).into_response()
}

async fn update_card_draft(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(draft_id): Path<i64>,
    Json(request): Json<UpdateCardDraftRequest>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let draft = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let mut workshop = CardWorkshop::new(store.connection_mut());
        match workshop.update_draft_for_user(profile.id, draft_id, request) {
            Ok(draft) => draft,
            Err(error) => return card_workshop_error_response(error),
        }
    };
    Json(draft).into_response()
}

async fn delete_card_draft(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(draft_id): Path<i64>,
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
        let mut workshop = CardWorkshop::new(store.connection_mut());
        match workshop.delete_draft_for_user(profile.id, draft_id) {
            Ok(deleted) => deleted,
            Err(error) => return card_workshop_error_response(error),
        }
    };
    if !deleted {
        return card_workshop_error_response(crate::card_workshop::CardWorkshopError::NotFound);
    }
    Json(AuthMessageResponse {
        message: "Card draft deleted",
    })
    .into_response()
}

async fn publish_card_draft(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(draft_id): Path<i64>,
    Json(request): Json<PublishCardDraftRequest>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let revision = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let mut workshop = CardWorkshop::new(store.connection_mut());
        match workshop.publish_draft_for_user(profile.id, draft_id, request) {
            Ok(revision) => revision,
            Err(error) => return card_workshop_error_response(error),
        }
    };
    Json(revision).into_response()
}

async fn run_card_draft_scenario(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(draft_id): Path<i64>,
    Json(request): Json<CardDraftScenarioRequest>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let prepared = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let workshop = CardWorkshop::new(store.connection_mut());
        match workshop.prepare_draft_scenario_for_user(profile.id, draft_id, request) {
            Ok(prepared) => prepared,
            Err(error) => return card_workshop_error_response(error),
        }
    };
    match prepared
        .run()
        .and_then(CardDraftScenarioResponse::from_result)
    {
        Ok(result) => Json(result).into_response(),
        Err(error) => card_workshop_error_response(error),
    }
}

async fn run_card_evidence(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<CardEvidenceRequest>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let input = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let workshop = CardWorkshop::new(store.connection_mut());
        match workshop.resolve_evidence_for_user(profile.id, request) {
            Ok(input) => input,
            Err(error) => return card_workshop_error_response(error),
        }
    };
    match tokio::task::spawn_blocking(move || crate::ai_lab::card_evidence::run_comparison(input))
        .await
    {
        Ok(Ok(report)) => Json(report).into_response(),
        Ok(Err(error)) => {
            card_workshop_error_response(crate::card_workshop::CardWorkshopError::Evidence(error))
        }
        Err(error) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ApiError {
                message: format!("Card evidence task failed: {error}"),
            }),
        )
            .into_response(),
    }
}

async fn card_revision_history(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(card_id): Path<String>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let history = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let workshop = CardWorkshop::new(store.connection_mut());
        match workshop.revision_history_for_user(profile.id, &card_id) {
            Ok(history) => history,
            Err(error) => return card_workshop_error_response(error),
        }
    };
    Json(history).into_response()
}

async fn card_artwork_library(
    State(state): State<SharedState>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let mut store = state
        .store
        .lock()
        .expect("store lock should not be poisoned");
    match CardWorkshop::new(store.connection_mut()).artwork_library_for_user(profile.id) {
        Ok(library) => Json(library).into_response(),
        Err(error) => card_workshop_error_response(error),
    }
}

async fn upload_card_artwork(
    State(state): State<SharedState>,
    headers: HeaderMap,
    body: Bytes,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let media_type = headers
        .get(axum::http::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok());
    let mut store = state
        .store
        .lock()
        .expect("store lock should not be poisoned");
    match CardWorkshop::new(store.connection_mut())
        .upload_artwork_for_user(profile.id, media_type, &body)
    {
        Ok(asset) => Json(asset).into_response(),
        Err(error) => card_workshop_error_response(error),
    }
}

/// Public by unguessable asset ID, like seat links, so `<img>` can load it without a bearer token.
async fn card_artwork_image(
    State(state): State<SharedState>,
    Path(asset_id): Path<String>,
) -> impl IntoResponse {
    let mut store = state
        .store
        .lock()
        .expect("store lock should not be poisoned");
    match crate::card_workshop::artwork::load_artwork_image(store.connection_mut(), &asset_id) {
        Ok(Some(image)) => (
            [
                (axum::http::header::CONTENT_TYPE, image.media_type),
                (
                    axum::http::header::CACHE_CONTROL,
                    "public, max-age=31536000, immutable",
                ),
                (axum::http::header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            ],
            image.bytes,
        )
            .into_response(),
        Ok(None) => card_workshop_error_response(crate::card_workshop::CardWorkshopError::NotFound),
        Err(error) => card_workshop_error_response(error),
    }
}

async fn create_card_artwork_identity(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<crate::card_workshop::artwork::CreateCardArtworkIdentityRequest>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let mut store = state
        .store
        .lock()
        .expect("store lock should not be poisoned");
    match CardWorkshop::new(store.connection_mut())
        .create_artwork_identity_for_user(profile.id, request)
    {
        Ok(identity) => Json(identity).into_response(),
        Err(error) => card_workshop_error_response(error),
    }
}

async fn update_card_artwork_identity(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(identity_id): Path<String>,
    Json(request): Json<crate::card_workshop::artwork::UpdateCardArtworkIdentityRequest>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let mut store = state
        .store
        .lock()
        .expect("store lock should not be poisoned");
    match CardWorkshop::new(store.connection_mut()).update_artwork_identity_for_user(
        profile.id,
        &identity_id,
        request,
    ) {
        Ok(identity) => Json(identity).into_response(),
        Err(error) => card_workshop_error_response(error),
    }
}

async fn export_card_revision(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(id): Path<rune_lanes_core::CardRevisionId>,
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
        let workshop = CardWorkshop::new(store.connection_mut());
        match workshop.export_revision_for_user(profile.id, &id) {
            Ok(response) => response,
            Err(error) => return card_workshop_error_response(error),
        }
    };
    Json(response).into_response()
}

async fn preview_card_transfer(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(transfer): Json<rune_lanes_core::CardRevisionTransfer>,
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
        let workshop = CardWorkshop::new(store.connection_mut());
        match workshop.preview_transfer_for_user(profile.id, &transfer) {
            Ok(response) => response,
            Err(error) => return card_workshop_error_response(error),
        }
    };
    Json(response).into_response()
}

async fn import_card_transfer(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(transfer): Json<rune_lanes_core::CardRevisionTransfer>,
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
        let mut workshop = CardWorkshop::new(store.connection_mut());
        match workshop.import_transfer_for_user(profile.id, transfer) {
            Ok(response) => response,
            Err(error) => return card_workshop_error_response(error),
        }
    };
    Json(response).into_response()
}

async fn export_card_pack(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(id): Path<rune_lanes_core::CardPackRevisionId>,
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
        let workshop = CardWorkshop::new(store.connection_mut());
        match workshop.export_pack_for_user(profile.id, &id) {
            Ok(response) => response,
            Err(error) => return card_workshop_error_response(error),
        }
    };
    Json(response).into_response()
}

async fn preview_card_pack(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(transfer): Json<rune_lanes_core::CardPackTransfer>,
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
        let workshop = CardWorkshop::new(store.connection_mut());
        match workshop.preview_pack_for_user(profile.id, &transfer) {
            Ok(response) => response,
            Err(error) => return card_workshop_error_response(error),
        }
    };
    Json(response).into_response()
}

async fn import_card_pack(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(transfer): Json<rune_lanes_core::CardPackTransfer>,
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
        let mut workshop = CardWorkshop::new(store.connection_mut());
        match workshop.import_pack_for_user(profile.id, transfer) {
            Ok(response) => response,
            Err(error) => return card_workshop_error_response(error),
        }
    };
    Json(response).into_response()
}

async fn fork_card_revision(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path((card_id, revision)): Path<(String, u32)>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let draft = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let mut workshop = CardWorkshop::new(store.connection_mut());
        match workshop.fork_revision_for_user(profile.id, &card_id, revision) {
            Ok(draft) => draft,
            Err(error) => return card_workshop_error_response(error),
        }
    };
    Json(draft).into_response()
}

async fn shared_match_ws(
    ws: WebSocketUpgrade,
    State(state): State<SharedState>,
    Path((match_id, seat_token)): Path<(String, String)>,
) -> impl IntoResponse {
    match SharedMatchLifecycle::new(state.clone()).seat_exists(&match_id, &seat_token) {
        Ok(true) => {}
        Ok(false) => return shared_not_found_response(),
        Err(error) => return store_error_response(error),
    }

    ws.on_upgrade(move |socket| handle_shared_socket(socket, state, match_id, seat_token))
        .into_response()
}

/// Thin WebSocket adapter over `SharedMatchLifecycle`: it moves messages between the socket and
/// the seat connection, which decides replies, notifications and when to close.
async fn handle_shared_socket(
    mut socket: WebSocket,
    state: SharedState,
    match_id: String,
    seat_token: String,
) {
    let connection = match SharedMatchLifecycle::new(state.clone()).connect(&match_id, &seat_token)
    {
        Ok(connection) => connection,
        Err(error) => {
            let _ = send_shared_message(
                &mut socket,
                SharedServerMessage::Error {
                    message: format!("Could not establish shared match session: {error}"),
                },
            )
            .await;
            return;
        }
    };

    let mut receiver = state.match_sender(connection.match_id()).subscribe();
    let mut checks = time::interval(SHARED_SEAT_CHECK_INTERVAL);
    let mut last_client_message = Instant::now();
    if let Some(message) = connection.snapshot()
        && send_shared_message(&mut socket, message).await.is_err()
    {
        connection.finish();
        return;
    }
    connection.announce();

    loop {
        tokio::select! {
            received = socket.next() => {
                let Some(Ok(message)) = received else {
                    break;
                };
                if !connection.is_current() {
                    break;
                }
                last_client_message = Instant::now();
                match message {
                    Message::Text(text) => {
                        let outcome = connection.handle_text(&text, unix_timestamp());
                        if !outcome.keep_open {
                            break;
                        }
                        if let Some(reply) = outcome.reply {
                            let _ = send_shared_message(&mut socket, reply).await;
                        }
                        if outcome.notify_others {
                            connection.announce();
                        }
                    }
                    Message::Close(_) => break,
                    _ => {}
                }
            }
            _ = checks.tick() => {
                if connection.should_close(last_client_message.elapsed()) {
                    break;
                }
            }
            broadcast = receiver.recv() => {
                if broadcast.is_err() || !connection.is_current() {
                    break;
                }
                if let Some(message) = connection.snapshot()
                    && send_shared_message(&mut socket, message).await.is_err()
                {
                    break;
                }
            }
        }
    }

    connection.finish();
}

async fn send_shared_message(
    socket: &mut WebSocket,
    message: SharedServerMessage,
) -> Result<(), axum::Error> {
    let text = serde_json::to_string(&message).expect("server message should serialize");
    socket.send(Message::Text(text.into())).await
}
