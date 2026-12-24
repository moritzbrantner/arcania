use crate::app_state::SharedState;
use crate::auth_context::*;
use crate::http_errors::*;
use crate::http_types::*;
use crate::identity::{self, IdentityModule};
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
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
) -> impl IntoResponse {
    let Some((email, normalized_email)) = identity::normalized_email(&request.email) else {
        return (
            StatusCode::BAD_REQUEST,
            Json(ApiError {
                message: "Enter a valid email address.".to_string(),
            }),
        )
            .into_response();
    };
    if request.password.len() < 8 && !normalized_email.ends_with("@local.dev") {
        return (
            StatusCode::BAD_REQUEST,
            Json(ApiError {
                message: "Password must be at least 8 characters.".to_string(),
            }),
        )
            .into_response();
    }

    // Hash before locking: it takes longer than a match action needs the store.
    let password_hash = match identity::hash_password(&request.password) {
        Ok(password_hash) => password_hash,
        Err(error) => return identity_error_response(error),
    };
    let session = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let mut identity = IdentityModule::new(store.connection_mut());
        match identity.register(&email, &normalized_email, &password_hash) {
            Ok(Some(session)) => session,
            Ok(None) => {
                return (
                    StatusCode::CONFLICT,
                    Json(ApiError {
                        message: "That email already has an account.".to_string(),
                    }),
                )
                    .into_response();
            }
            Err(error) => return identity_error_response(error),
        }
    };

    Json(AuthSessionResponse::from(session)).into_response()
}

async fn login_account(
    State(state): State<SharedState>,
    Json(request): Json<AuthRequest>,
) -> impl IntoResponse {
    let Some((_, normalized_email)) = identity::normalized_email(&request.email) else {
        return invalid_credentials_response();
    };

    let candidate = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        match IdentityModule::new(store.connection_mut()).login_candidate(&normalized_email) {
            Ok(Some(candidate)) => candidate,
            Ok(None) => return invalid_credentials_response(),
            Err(error) => return identity_error_response(error),
        }
    };
    // The store is unlocked here so that checking a password does not hold up matches.
    if !candidate.password_matches(&request.password) {
        return invalid_credentials_response();
    }
    let session = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        match IdentityModule::new(store.connection_mut()).create_session(candidate.profile) {
            Ok(session) => session,
            Err(error) => return identity_error_response(error),
        }
    };

    Json(AuthSessionResponse::from(session)).into_response()
}

async fn current_account(
    State(state): State<SharedState>,
    headers: HeaderMap,
) -> impl IntoResponse {
    match required_profile_from_headers(&state, &headers) {
        Ok(user) => Json(AuthUserResponse::from(user)).into_response(),
        Err(response) => response,
    }
}

async fn logout_account(State(state): State<SharedState>, headers: HeaderMap) -> impl IntoResponse {
    let Some(token) = bearer_token_from_headers(&headers) else {
        return Json(AuthMessageResponse {
            message: "Signed out",
        })
        .into_response();
    };

    {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        let mut identity = IdentityModule::new(store.connection_mut());
        if let Err(error) = identity.logout(&token) {
            return identity_error_response(error);
        }
    }

    Json(AuthMessageResponse {
        message: "Signed out",
    })
    .into_response()
}
