use crate::app_state::SharedState;
use crate::http_errors::*;
use crate::http_types::*;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};

pub(super) fn routes() -> Router<SharedState> {
    Router::new()
        .route("/api/dev/match-scenarios", get(list_match_scenarios))
        .route(
            "/api/dev/match-scenarios/{scenario_id}/matches",
            post(create_match_scenario),
        )
}

async fn list_match_scenarios() -> impl IntoResponse {
    let scenarios = crate::match_session::scenarios::match_scenarios()
        .into_iter()
        .map(MatchScenarioSummary::from)
        .collect();

    Json(MatchScenarioListResponse { scenarios }).into_response()
}

async fn create_match_scenario(
    State(state): State<SharedState>,
    Path(scenario_id): Path<String>,
) -> impl IntoResponse {
    let Some(match_state) = crate::match_session::scenarios::build_match_scenario(&scenario_id)
    else {
        return (
            StatusCode::NOT_FOUND,
            Json(ApiError {
                message: format!("Match scenario {scenario_id} was not found"),
            }),
        )
            .into_response();
    };

    let created = {
        let mut store = state
            .store
            .lock()
            .expect("store lock should not be poisoned");
        match store.create_scenario_match(&scenario_id, match_state) {
            Ok(created) => created,
            Err(error) => return store_error_response(error),
        }
    };

    Json(MatchResponse::from(created)).into_response()
}
