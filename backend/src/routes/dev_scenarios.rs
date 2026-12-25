use super::failure::{ApiFailure, ApiResult};
use crate::app_state::SharedState;
use crate::hero_appearances::solo_match_response;
use crate::http_types::{MatchResponse, MatchScenarioListResponse, MatchScenarioSummary};
use crate::match_session::scenarios::{build_match_scenario, match_scenarios};
use axum::extract::{Path, State};
use axum::http::StatusCode;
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

async fn list_match_scenarios() -> Json<MatchScenarioListResponse> {
    let scenarios = match_scenarios()
        .into_iter()
        .map(MatchScenarioSummary::from)
        .collect();
    Json(MatchScenarioListResponse { scenarios })
}

async fn create_match_scenario(
    State(state): State<SharedState>,
    Path(scenario_id): Path<String>,
) -> ApiResult<MatchResponse> {
    let match_state = build_match_scenario(&scenario_id).ok_or_else(|| {
        ApiFailure::new(
            StatusCode::NOT_FOUND,
            format!("Match scenario {scenario_id} was not found"),
        )
    })?;
    let mut store = state.lock_store();
    let created = store.create_scenario_match(&scenario_id, match_state)?;
    Ok(Json(solo_match_response(&mut store, created, None, &[])?))
}
