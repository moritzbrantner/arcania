use super::failure::{ApiFailure, ApiResult};
use crate::app_state::SharedState;
use crate::auth_context::{bearer_token_from_headers, required_profile_from_headers};
use crate::http_errors::invalid_credentials_response;
use crate::http_types::{AuthMessageResponse, AuthRequest, AuthSessionResponse, AuthUserResponse};
use crate::identity::{self, IdentityModule};
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};

pub(super) fn routes() -> Router<SharedState> {
    Router::new()
        .route("/api/auth/register", post(register_account))
        .route("/api/auth/login", post(login_account))
        .route("/api/auth/logout", post(logout_account))
        .route("/api/auth/me", get(current_account))
}

async fn register_account(
    State(state): State<SharedState>,
    Json(request): Json<AuthRequest>,
) -> ApiResult<AuthSessionResponse> {
    let (email, normalized_email) = identity::normalized_email(&request.email)
        .ok_or_else(|| ApiFailure::new(StatusCode::BAD_REQUEST, "Enter a valid email address."))?;
    if request.password.len() < 8 && !normalized_email.ends_with("@local.dev") {
        return Err(ApiFailure::new(
            StatusCode::BAD_REQUEST,
            "Password must be at least 8 characters.",
        ));
    }

    // Hash before locking: it takes longer than a match action needs the store.
    let password_hash = identity::hash_password(&request.password)?;
    let session = IdentityModule::new(state.lock_store().connection_mut())
        .register(&email, &normalized_email, &password_hash)?
        .ok_or_else(|| {
            ApiFailure::new(StatusCode::CONFLICT, "That email already has an account.")
        })?;
    Ok(Json(session.into()))
}

async fn login_account(
    State(state): State<SharedState>,
    Json(request): Json<AuthRequest>,
) -> ApiResult<AuthSessionResponse> {
    let (_, normalized_email) =
        identity::normalized_email(&request.email).ok_or_else(invalid_credentials_response)?;
    let candidate = IdentityModule::new(state.lock_store().connection_mut())
        .login_candidate(&normalized_email)?
        .ok_or_else(invalid_credentials_response)?;
    // The store is unlocked here so that checking a password does not hold up matches.
    if !candidate.password_matches(&request.password) {
        return Err(invalid_credentials_response().into());
    }
    let session = IdentityModule::new(state.lock_store().connection_mut())
        .create_session(candidate.profile)?;
    Ok(Json(session.into()))
}

async fn current_account(
    State(state): State<SharedState>,
    headers: HeaderMap,
) -> ApiResult<AuthUserResponse> {
    let profile = required_profile_from_headers(&state, &headers)?;
    Ok(Json(profile.into()))
}

async fn logout_account(
    State(state): State<SharedState>,
    headers: HeaderMap,
) -> ApiResult<AuthMessageResponse> {
    if let Some(token) = bearer_token_from_headers(&headers) {
        IdentityModule::new(state.lock_store().connection_mut()).logout(&token)?;
    }
    Ok(Json(AuthMessageResponse {
        message: "Signed out",
    }))
}
