use super::*;

const MANTLE: &str = "pyromancer-ember-mantle";

/// An account whose Pyromancer has reached the level that unlocks the Ember Mantle.
async fn account_with_mantle(app: &Router, path: &std::path::Path, email: &str) -> String {
    let token = register_test_account(app.clone(), email).await;
    rusqlite::Connection::open(path)
        .expect("database should open")
        .execute(
            "INSERT INTO hero_mastery (user_id, hero_type, xp)
             SELECT id, 'pyromancer', 300 FROM users WHERE email = ?1",
            [email],
        )
        .expect("hero mastery should insert");
    token
}

async fn send(
    app: &Router,
    method: &str,
    uri: &str,
    token: Option<&str>,
    body: &str,
) -> (StatusCode, serde_json::Value) {
    let mut request = Request::builder()
        .method(method)
        .uri(uri)
        .header("content-type", "application/json");
    if let Some(token) = token {
        request = request.header("authorization", format!("Bearer {token}"));
    }
    json_request(
        app.clone(),
        request
            .body(Body::from(body.to_string()))
            .expect("request should build"),
    )
    .await
}

async fn select(app: &Router, token: Option<&str>, appearance_id: &str) -> StatusCode {
    let uri = "/api/progression/heroes/pyromancer/appearance";
    let body = format!(r#"{{"appearanceId":"{appearance_id}"}}"#);
    send(app, "POST", uri, token, &body).await.0
}

fn assignment(response: &serde_json::Value, side: &str) -> (String, String, String) {
    let assignment = response["heroAppearances"]
        .as_array()
        .expect("appearances should be a list")
        .iter()
        .find(|assignment| assignment["side"] == side)
        .unwrap_or_else(|| panic!("{side} should have an appearance: {response}"));
    let field = |name: &str| assignment[name].as_str().unwrap_or_default().to_string();
    (field("heroType"), field("appearanceId"), field("source"))
}

fn expected(hero_type: &str, appearance_id: &str, source: &str) -> (String, String, String) {
    (hero_type.into(), appearance_id.into(), source.into())
}

#[tokio::test]
async fn saving_an_appearance_needs_an_account_and_the_unlock() {
    let path = test_db_path("appearance-save");
    let app = create_app(SqliteMatchStore::new(&path).expect("store should open"));
    let token = account_with_mantle(&app, &path, "mantle@example.com").await;

    assert_eq!(select(&app, None, MANTLE).await, StatusCode::UNAUTHORIZED);
    for refused in ["pyromancer-inferno-crown", "warden-base", "unknown"] {
        assert_eq!(
            select(&app, Some(&token), refused).await,
            StatusCode::BAD_REQUEST,
            "{refused}"
        );
    }
    assert_eq!(select(&app, Some(&token), MANTLE).await, StatusCode::OK);

    let (_, progression) = send(&app, "GET", "/api/progression", Some(&token), "").await;
    let selected = progression["heroAppearances"]
        .as_array()
        .expect("appearances should be a list")
        .iter()
        .find(|hero| hero["heroType"] == "pyromancer")
        .expect("pyromancer should be listed")["selectedAppearanceId"]
        .clone();
    assert_eq!(selected, MANTLE);
    let _ = fs::remove_file(path);
}

#[tokio::test]
async fn solo_match_responses_show_the_owners_appearance() {
    let path = test_db_path("appearance-solo");
    let app = create_app(SqliteMatchStore::new(&path).expect("store should open"));
    let token = account_with_mantle(&app, &path, "solo@example.com").await;
    assert_eq!(select(&app, Some(&token), MANTLE).await, StatusCode::OK);

    let body = r#"{"heroType":"pyromancer"}"#;
    let (status, created) = send(&app, "POST", "/api/matches", Some(&token), body).await;
    assert_eq!(status, StatusCode::OK);
    let match_uri = format!(
        "/api/matches/{}",
        created["matchId"].as_str().expect("match id should exist")
    );
    let (_, loaded) = send(&app, "GET", &match_uri, Some(&token), "").await;
    let (status, advanced) = send(
        &app,
        "POST",
        &format!("{match_uri}/actions"),
        Some(&token),
        r#"{"type":"startAttackPhase"}"#,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{advanced}");

    for response in [&created, &loaded, &advanced] {
        assert_eq!(
            assignment(response, "player"),
            expected("pyromancer", MANTLE, "ownerSelection")
        );
        assert_eq!(assignment(response, "opponent").2, "base");
    }

    let (_, anonymous) = send(&app, "POST", "/api/matches", None, body).await;
    assert_eq!(
        assignment(&anonymous, "player"),
        expected("pyromancer", "pyromancer-base", "base")
    );
    let _ = fs::remove_file(path);
}

#[tokio::test]
async fn every_shared_seat_sees_each_participants_appearance() {
    let path = test_db_path("appearance-shared");
    let app = create_app(SqliteMatchStore::new(&path).expect("store should open"));
    let token = account_with_mantle(&app, &path, "shared@example.com").await;
    assert_eq!(select(&app, Some(&token), MANTLE).await, StatusCode::OK);

    let (_, created) = send(&app, "POST", "/api/shared-matches", None, "{}").await;
    let match_id = created["matchId"].as_str().expect("match id should exist");
    let seat_uri = |field: &str| {
        let url = created[field].as_str().expect("seat URL should exist");
        format!(
            "/api/shared-matches/{match_id}/seats/{}",
            seat_token_from_url(url)
        )
    };
    let (player, opponent) = (seat_uri("playerSeatUrl"), seat_uri("inviteSeatUrl"));

    let (_, waiting) = send(
        &app,
        "POST",
        &format!("{player}/join"),
        Some(&token),
        r#"{"heroType":"pyromancer"}"#,
    )
    .await;
    assert_eq!(waiting["heroAppearances"].as_array().map(Vec::len), Some(1));

    // The same Hero on the other side keeps its own, unselected appearance.
    let (status, joined) = send(
        &app,
        "POST",
        &format!("{opponent}/join"),
        None,
        r#"{"heroType":"pyromancer"}"#,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (_, player_view) = send(&app, "GET", &player, None, "").await;
    let (_, opponent_view) = send(&app, "GET", &opponent, None, "").await;

    for response in [&joined, &player_view, &opponent_view] {
        assert_eq!(
            assignment(response, "player"),
            expected("pyromancer", MANTLE, "ownerSelection")
        );
        assert_eq!(
            assignment(response, "opponent"),
            expected("pyromancer", "pyromancer-base", "base")
        );
    }
    let _ = fs::remove_file(path);
}
