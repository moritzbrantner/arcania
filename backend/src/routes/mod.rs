use crate::ai_lab::card_evidence::{CardEvidenceReport, run_comparison};
use crate::app_state::{AppState, SharedState};
use crate::auth_context::required_profile_from_headers;
use crate::card_catalog::{CatalogResponse, starter_catalog};
use crate::card_workshop::artwork::{
    CardArtworkAsset, CardArtworkIdentity, CardArtworkLibrary, CreateCardArtworkIdentityRequest,
    UpdateCardArtworkIdentityRequest, load_artwork_image,
};
use crate::card_workshop::evidence::CardEvidenceRequest;
use crate::card_workshop::scenarios::CardDraftScenarioRequest;
use crate::card_workshop::{
    CardDraft, CardDraftListResponse, CardRevisionHistoryResponse, CardTransferPreview,
    CardWorkshop, CardWorkshopError, CreateCardDraftRequest, PublishCardDraftRequest,
    PublishedCardRevisionRecord, UpdateCardDraftRequest,
};
use crate::http_errors::{
    card_workshop_error_response, shared_not_found_response, store_error_response,
};
use crate::http_types::{AuthMessageResponse, CardDraftScenarioResponse, SharedServerMessage};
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
use failure::{ApiFailure, ApiResult};
use futures_util::StreamExt;
use rune_lanes_core::{
    CardDefinition, CardDefinitionPreview, CardRevisionId, CardRevisionTransfer,
};
use std::path::Path as FilePath;
use std::sync::Arc;
use tokio::time::{self, Instant};
use tower_http::cors::{Any, CorsLayer};
use tower_http::services::{ServeDir, ServeFile};
use tower_http::set_status::SetStatus;

mod auth;
mod decks;
#[cfg(debug_assertions)]
mod dev_scenarios;
mod failure;
mod matches;
mod preferences;
mod profile;
mod progression;
mod replays;
mod shared_matches;

/// The API. The caller adds the fallback for every other path.
pub fn create_app(store: SqliteMatchStore) -> Router {
    let state = Arc::new(AppState::new(store));
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::GET, Method::POST, Method::PATCH, Method::DELETE])
        .allow_headers(Any);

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

    router.layer(cors).with_state(state)
}

/// The built frontend. Unknown paths get `index.html`, because the client owns the app routes.
pub fn frontend_files(directory: &FilePath) -> ServeDir<SetStatus<ServeFile>> {
    ServeDir::new(directory).not_found_service(ServeFile::new(directory.join("index.html")))
}

async fn health() -> &'static str {
    "ok"
}

async fn catalog_cards() -> Json<CatalogResponse> {
    Json(CatalogResponse {
        cards: starter_catalog(),
    })
}

async fn list_card_drafts(
    State(state): State<SharedState>,
    headers: HeaderMap,
) -> ApiResult<CardDraftListResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let drafts =
        CardWorkshop::new(state.lock_store().connection_mut()).list_drafts_for_user(profile.id)?;
    Ok(Json(drafts))
}

async fn create_card_draft(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<CreateCardDraftRequest>,
) -> ApiResult<CardDraft> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let draft = CardWorkshop::new(state.lock_store().connection_mut())
        .create_draft_for_user(profile.id, request)?;
    Ok(Json(draft))
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CardDefinitionPreviewRequest {
    definition: CardDefinition,
}

/// Read-only: core validation and mechanical text for an unsaved definition.
async fn preview_card_definition(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<CardDefinitionPreviewRequest>,
) -> ApiResult<CardDefinitionPreview> {
    required_profile_from_headers(&state, &headers)?;
    Ok(Json(request.definition.preview()))
}

async fn load_card_draft(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(draft_id): Path<i64>,
) -> ApiResult<CardDraft> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let draft = CardWorkshop::new(state.lock_store().connection_mut())
        .load_draft_for_user(profile.id, draft_id)?
        .ok_or(CardWorkshopError::NotFound)?;
    Ok(Json(draft))
}

async fn update_card_draft(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(draft_id): Path<i64>,
    Json(request): Json<UpdateCardDraftRequest>,
) -> ApiResult<CardDraft> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let draft = CardWorkshop::new(state.lock_store().connection_mut())
        .update_draft_for_user(profile.id, draft_id, request)?;
    Ok(Json(draft))
}

async fn delete_card_draft(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(draft_id): Path<i64>,
) -> ApiResult<AuthMessageResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let deleted = CardWorkshop::new(state.lock_store().connection_mut())
        .delete_draft_for_user(profile.id, draft_id)?;
    if !deleted {
        return Err(CardWorkshopError::NotFound.into());
    }
    Ok(Json(AuthMessageResponse {
        message: "Card draft deleted",
    }))
}

async fn publish_card_draft(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(draft_id): Path<i64>,
    Json(request): Json<PublishCardDraftRequest>,
) -> ApiResult<PublishedCardRevisionRecord> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let revision = CardWorkshop::new(state.lock_store().connection_mut())
        .publish_draft_for_user(profile.id, draft_id, request)?;
    Ok(Json(revision))
}

async fn run_card_draft_scenario(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(draft_id): Path<i64>,
    Json(request): Json<CardDraftScenarioRequest>,
) -> ApiResult<CardDraftScenarioResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    // The store is unlocked before the scenario runs.
    let prepared = CardWorkshop::new(state.lock_store().connection_mut())
        .prepare_draft_scenario_for_user(profile.id, draft_id, request)?;
    let result = prepared
        .run()
        .and_then(CardDraftScenarioResponse::from_result)?;
    Ok(Json(result))
}

async fn run_card_evidence(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<CardEvidenceRequest>,
) -> ApiResult<CardEvidenceReport> {
    let profile = required_profile_from_headers(&state, &headers)?;
    // The store is unlocked before the self-play runs.
    let input = CardWorkshop::new(state.lock_store().connection_mut())
        .resolve_evidence_for_user(profile.id, request)?;
    let report = tokio::task::spawn_blocking(move || run_comparison(input))
        .await
        .map_err(|error| {
            ApiFailure::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Card evidence task failed: {error}"),
            )
        })?
        .map_err(CardWorkshopError::Evidence)?;
    Ok(Json(report))
}

async fn card_revision_history(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(card_id): Path<String>,
) -> ApiResult<CardRevisionHistoryResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let history = CardWorkshop::new(state.lock_store().connection_mut())
        .revision_history_for_user(profile.id, &card_id)?;
    Ok(Json(history))
}

async fn card_artwork_library(
    State(state): State<SharedState>,
    headers: HeaderMap,
) -> ApiResult<CardArtworkLibrary> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let library = CardWorkshop::new(state.lock_store().connection_mut())
        .artwork_library_for_user(profile.id)?;
    Ok(Json(library))
}

async fn upload_card_artwork(
    State(state): State<SharedState>,
    headers: HeaderMap,
    body: Bytes,
) -> ApiResult<CardArtworkAsset> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let media_type = headers
        .get(axum::http::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok());
    let asset = CardWorkshop::new(state.lock_store().connection_mut())
        .upload_artwork_for_user(profile.id, media_type, &body)?;
    Ok(Json(asset))
}

/// Public by unguessable asset ID, like seat links, so `<img>` can load it without a bearer token.
async fn card_artwork_image(
    State(state): State<SharedState>,
    Path(asset_id): Path<String>,
) -> Result<impl IntoResponse, ApiFailure> {
    let image = load_artwork_image(state.lock_store().connection_mut(), &asset_id)?
        .ok_or(CardWorkshopError::NotFound)?;
    Ok((
        [
            (axum::http::header::CONTENT_TYPE, image.media_type),
            (
                axum::http::header::CACHE_CONTROL,
                "public, max-age=31536000, immutable",
            ),
            (axum::http::header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        ],
        image.bytes,
    ))
}

async fn create_card_artwork_identity(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<CreateCardArtworkIdentityRequest>,
) -> ApiResult<CardArtworkIdentity> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let identity = CardWorkshop::new(state.lock_store().connection_mut())
        .create_artwork_identity_for_user(profile.id, request)?;
    Ok(Json(identity))
}

async fn update_card_artwork_identity(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(identity_id): Path<String>,
    Json(request): Json<UpdateCardArtworkIdentityRequest>,
) -> ApiResult<CardArtworkIdentity> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let identity = CardWorkshop::new(state.lock_store().connection_mut())
        .update_artwork_identity_for_user(profile.id, &identity_id, request)?;
    Ok(Json(identity))
}

async fn export_card_revision(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Path(id): Path<CardRevisionId>,
) -> ApiResult<CardRevisionTransfer> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let transfer = CardWorkshop::new(state.lock_store().connection_mut())
        .export_revision_for_user(profile.id, &id)?;
    Ok(Json(transfer))
}

async fn preview_card_transfer(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(transfer): Json<CardRevisionTransfer>,
) -> ApiResult<CardTransferPreview> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let preview = CardWorkshop::new(state.lock_store().connection_mut())
        .preview_transfer_for_user(profile.id, &transfer)?;
    Ok(Json(preview))
}

async fn import_card_transfer(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(transfer): Json<CardRevisionTransfer>,
) -> ApiResult<CardTransferPreview> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let imported = CardWorkshop::new(state.lock_store().connection_mut())
        .import_transfer_for_user(profile.id, transfer)?;
    Ok(Json(imported))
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
) -> ApiResult<CardDraft> {
    let profile = required_profile_from_headers(&state, &headers)?;
    let draft = CardWorkshop::new(state.lock_store().connection_mut())
        .fork_revision_for_user(profile.id, &card_id, revision)?;
    Ok(Json(draft))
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
