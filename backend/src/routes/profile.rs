use crate::app_state::SharedState;
use crate::auth_context::*;
use crate::http_errors::*;
use crate::http_types::*;
use crate::identity::{GeneratedAvatar, IdentityModule};
use crate::match_access::MatchAccess;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, patch};
use axum::{Json, Router};

pub(super) fn routes() -> Router<SharedState> {
    Router::new()
        .route("/api/profile", get(load_profile).patch(update_profile))
        .route("/api/profile/preferred-hero", patch(update_preferred_hero))
        .route("/api/profile/matches", get(list_profile_matches))
}

async fn load_profile(State(state): State<SharedState>, headers: HeaderMap) -> impl IntoResponse {
    match required_profile_from_headers(&state, &headers) {
        Ok(profile) => Json(AuthUserResponse::from(profile)).into_response(),
        Err(response) => response,
    }
}

async fn update_profile(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<UpdateProfileRequest>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let display_name = request.display_name.trim();
    if display_name.is_empty() || display_name.len() > 32 {
        return (
            StatusCode::BAD_REQUEST,
            Json(ApiError {
                message: "Display name must be between 1 and 32 characters.".to_string(),
            }),
        )
            .into_response();
    }
    if !generated_avatar_is_valid(&request.avatar) {
        return (
            StatusCode::BAD_REQUEST,
            Json(ApiError {
                message: "Choose a valid generated avatar.".to_string(),
            }),
        )
            .into_response();
    }

    let updated = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let mut identity = IdentityModule::new(store.connection_mut());
        match identity.update_profile(
            profile.id,
            &request.handle,
            display_name,
            GeneratedAvatar {
                symbol: request.avatar.symbol,
                color: request.avatar.color,
            },
            request
                .preferred_hero_type
                .unwrap_or(profile.preferred_hero_type),
            request
                .board_visual_mode
                .unwrap_or(profile.board_visual_mode),
        ) {
            Ok(Some(profile)) => profile,
            Ok(None) => return unauthorized_response(),
            Err(error) => return identity_error_response(error),
        }
    };

    Json(AuthUserResponse::from(updated)).into_response()
}

async fn update_preferred_hero(
    State(state): State<SharedState>,
    headers: HeaderMap,
    Json(request): Json<UpdatePreferredHeroRequest>,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let updated = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let mut identity = IdentityModule::new(store.connection_mut());
        match identity.update_preferred_hero(profile.id, request.hero_type) {
            Ok(Some(profile)) => profile,
            Ok(None) => return unauthorized_response(),
            Err(error) => return identity_error_response(error),
        }
    };

    Json(AuthUserResponse::from(updated)).into_response()
}

async fn list_profile_matches(
    State(state): State<SharedState>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let profile = match required_profile_from_headers(&state, &headers) {
        Ok(profile) => profile,
        Err(response) => return response,
    };
    let matches = {
        let store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        match MatchAccess::new(&store).list_profile_matches(profile.id) {
            Ok(matches) => {
                let mut summaries = Vec::with_capacity(matches.len());
                for summary in matches {
                    let context = match store.viewer_context_for_user(&summary.id, profile.id) {
                        Ok(context) => context,
                        Err(error) => return store_error_response(error),
                    };
                    let (team, deck_name) = context.unwrap_or((
                        crate::match_session::Team::Player,
                        summary.player_deck_name.clone(),
                    ));
                    summaries.push(MatchSummary::for_viewer(summary, team, deck_name));
                }
                summaries
            }
            Err(error) => return store_error_response(error),
        }
    };

    Json(MatchArchiveResponse { matches }).into_response()
}

fn generated_avatar_is_valid(avatar: &GeneratedAvatarRequest) -> bool {
    const SYMBOLS: [&str; 6] = ["sparkles", "shield", "sword", "wand", "rune", "flame"];
    const COLORS: [&str; 6] = ["emerald", "indigo", "rose", "amber", "sky", "slate"];
    SYMBOLS.contains(&avatar.symbol.as_str()) && COLORS.contains(&avatar.color.as_str())
}
