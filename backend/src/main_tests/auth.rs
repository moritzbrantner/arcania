use super::*;

#[tokio::test]
async fn account_registration_creates_a_session_for_current_user() {
    let path = test_db_path("auth-register");
    let app = create_app(SqliteMatchStore::new(&path).expect("store should open"));

    let token = register_test_account(app.clone(), "player@example.com").await;
    assert!(!token.is_empty());

    let (status, current_user) = json_request(
        app,
        Request::builder()
            .uri("/api/auth/me")
            .header("authorization", format!("Bearer {token}"))
            .body(Body::empty())
            .expect("request should build"),
    )
    .await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(current_user["email"], "player@example.com");
    assert_eq!(current_user["handle"], "player");
    assert_eq!(current_user["displayName"], "player");
    assert!(current_user["avatar"]["symbol"].as_str().is_some());
    assert!(current_user["avatar"]["color"].as_str().is_some());
    assert_eq!(current_user["preferredHeroType"], "runekeeper");
    assert_eq!(current_user["boardVisualMode"], "3d");
    assert!(current_user["id"].as_i64().unwrap() > 0);

    let _ = fs::remove_file(path);
}

#[tokio::test]
async fn login_needs_the_right_password_and_opens_a_usable_session() {
    let path = test_db_path("auth-login");
    let app = create_app(SqliteMatchStore::new(&path).expect("store should open"));
    register_test_account(app.clone(), "player@example.com").await;
    let login = |email: &str, password: &str| {
        Request::builder()
            .method("POST")
            .uri("/api/auth/login")
            .header("content-type", "application/json")
            .body(Body::from(format!(
                r#"{{"email":"{email}","password":"{password}"}}"#
            )))
            .expect("request should build")
    };

    for (email, password) in [
        ("player@example.com", "password124"),
        ("nobody@example.com", "password123"),
    ] {
        let (status, body) = json_request(app.clone(), login(email, password)).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        assert!(body["token"].is_null());
    }

    let (status, session) =
        json_request(app.clone(), login("player@example.com", "password123")).await;
    assert_eq!(status, StatusCode::OK);
    let token = session["token"].as_str().expect("token should exist");
    let (status, current_user) = json_request(
        app,
        Request::builder()
            .uri("/api/auth/me")
            .header("authorization", format!("Bearer {token}"))
            .body(Body::empty())
            .expect("request should build"),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(current_user["email"], "player@example.com");

    let _ = fs::remove_file(path);
}
