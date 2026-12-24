use crate::card_workshop::CardWorkshopError;
use crate::deck_library::DeckLibraryError;
use crate::http_errors::*;
use crate::http_types::ApiError;
use crate::identity::IdentityError;
use crate::loadout_resolution::LoadoutResolutionError;
use crate::match_store::MatchStoreError;
use crate::preferences::PreferencesError;
use crate::progression::ProgressionError;
use crate::shared_match_lifecycle::SharedLifecycleError;
use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};

/// The JSON answer of a handler, or the error response the client gets instead.
pub(super) type ApiResult<T> = Result<Json<T>, ApiFailure>;

/// An error response. `?` maps every module error through `http_errors`.
pub(super) struct ApiFailure(Box<Response>);

impl ApiFailure {
    pub(super) fn new(status: StatusCode, message: impl Into<String>) -> Self {
        let message = message.into();
        (status, Json(ApiError { message })).into_response().into()
    }
}

impl IntoResponse for ApiFailure {
    fn into_response(self) -> Response {
        *self.0
    }
}

impl From<Response> for ApiFailure {
    fn from(response: Response) -> Self {
        Self(Box::new(response))
    }
}

macro_rules! failure_from {
    ($($error:ty => $response:path,)+) => {
        $(impl From<$error> for ApiFailure {
            fn from(error: $error) -> Self {
                $response(error).into()
            }
        })+
    };
}

failure_from! {
    CardWorkshopError => card_workshop_error_response,
    DeckLibraryError => deck_error_response,
    IdentityError => identity_error_response,
    LoadoutResolutionError => loadout_resolution_error_response,
    MatchStoreError => store_error_response,
    PreferencesError => preferences_error_response,
    ProgressionError => progression_error_response,
    SharedLifecycleError => shared_lifecycle_error_response,
}

fn shared_lifecycle_error_response(error: SharedLifecycleError) -> Response {
    match error {
        SharedLifecycleError::NotFound => shared_not_found_response(),
        SharedLifecycleError::Store(error) => store_error_response(error),
        SharedLifecycleError::Loadout(error) => loadout_resolution_error_response(error),
    }
}
