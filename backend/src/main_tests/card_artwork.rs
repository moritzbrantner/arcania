use super::*;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";
const CENTERED: &str = r#"{"focusX":0.5,"focusY":0.5,"zoom":1}"#;

fn authed(method: &str, uri: &str, token: &str, body: impl Into<Body>) -> Request<Body> {
    Request::builder()
        .method(method)
        .uri(uri)
        .header("authorization", format!("Bearer {token}"))
        .header("content-type", "application/json")
        .body(body.into())
        .expect("request should build")
}

fn upload(token: &str, media_type: &str, bytes: Vec<u8>) -> Request<Body> {
    Request::builder()
        .method("POST")
        .uri("/api/card-artwork")
        .header("authorization", format!("Bearer {token}"))
        .header("content-type", media_type)
        .body(Body::from(bytes))
        .expect("request should build")
}

/// Publishes a Unit Card and returns its exact revision ID as JSON.
async fn publish_card(app: Router, token: &str) -> serde_json::Value {
    let definition = r#"{"definition":{"id":"ash-duelist","name":"Ash Duelist","rarity":"advanced","cost":2,"text":"Steady.","kind":{"type":"unit","attack":2,"armor":3,"maxAp":2}}}"#;
    let (_, draft) = json_request(
        app.clone(),
        authed("POST", "/api/card-drafts", token, definition),
    )
    .await;
    let draft_id = draft["id"].as_i64().expect("draft id should exist");
    let (status, published) = json_request(
        app,
        authed(
            "POST",
            &format!("/api/card-drafts/{draft_id}/publish"),
            token,
            r#"{"version":1}"#,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    published["revision"]["id"].clone()
}

fn identity_body(
    name: &str,
    revision: &serde_json::Value,
    asset: Option<&str>,
    crop: &str,
) -> String {
    let asset = asset.map_or("null".to_string(), |id| format!("\"{id}\""));
    format!(
        r#"{{"name":"{name}","cardRevision":{revision},"artworkAssetId":{asset},"crop":{crop}}}"#
    )
}

#[tokio::test]
async fn uploaded_artwork_is_validated_and_served_by_asset_id() {
    let path = test_db_path("card-artwork-upload");
    let app = create_app(SqliteMatchStore::new(&path).expect("store should open"));
    let token = register_test_account(app.clone(), "artwork-upload@example.com").await;

    let (status, _) = json_request(
        app.clone(),
        Request::builder()
            .method("POST")
            .uri("/api/card-artwork")
            .header("content-type", "image/png")
            .body(Body::from(PNG.to_vec()))
            .expect("request should build"),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    for (media_type, bytes, message) in [
        (
            "image/svg+xml",
            b"<svg/>".to_vec(),
            "Artwork must be a PNG, JPEG or WebP image.",
        ),
        (
            "image/png",
            b"GIF89a".to_vec(),
            "Artwork content does not match its image type.",
        ),
        ("image/png", Vec::new(), "Artwork upload is empty."),
    ] {
        let (status, body) = json_request(app.clone(), upload(&token, media_type, bytes)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(body["message"], message);
    }
    let (status, _) = json_request(
        app.clone(),
        upload(&token, "image/png", vec![0; 2 * 1024 * 1024 + 1]),
    )
    .await;
    assert!(status.is_client_error());

    let (status, asset) =
        json_request(app.clone(), upload(&token, "image/png", PNG.to_vec())).await;
    assert_eq!(status, StatusCode::OK);
    let asset_id = asset["id"].as_str().expect("asset id").to_string();
    assert!(asset_id.starts_with("art-"));
    assert_eq!(asset["path"], format!("/api/card-artwork/{asset_id}"));

    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/api/card-artwork/{asset_id}"))
                .body(Body::empty())
                .expect("request should build"),
        )
        .await
        .expect("request should complete");
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["content-type"], "image/png");
    assert_eq!(response.headers()["x-content-type-options"], "nosniff");
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("body should read");
    assert_eq!(&bytes[..], PNG);

    let (status, library) = json_request(
        app.clone(),
        authed("GET", "/api/card-artwork", &token, Body::empty()),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(library["assets"], serde_json::json!([asset]));
    assert_eq!(library["identities"], serde_json::json!([]));

    let (status, _) = json_request(
        app,
        Request::builder()
            .uri("/api/card-artwork/art-missing")
            .body(Body::empty())
            .expect("request should build"),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let _ = fs::remove_file(path);
}

#[tokio::test]
async fn alternate_artwork_identities_never_change_the_published_revision() {
    let path = test_db_path("card-artwork-identities");
    let app = create_app(SqliteMatchStore::new(&path).expect("store should open"));
    let token = register_test_account(app.clone(), "artwork-identities@example.com").await;
    let revision = publish_card(app.clone(), &token).await;
    let (_, history_before) = json_request(
        app.clone(),
        authed(
            "GET",
            "/api/card-revisions/ash-duelist",
            &token,
            Body::empty(),
        ),
    )
    .await;
    let (_, asset) = json_request(app.clone(), upload(&token, "image/png", PNG.to_vec())).await;
    let asset_id = asset["id"].as_str().expect("asset id");

    let (status, uploaded) = json_request(
        app.clone(),
        authed(
            "POST",
            "/api/card-artwork-identities",
            &token,
            identity_body(
                "Ember portrait",
                &revision,
                Some(asset_id),
                r#"{"focusX":0.25,"focusY":0.75,"zoom":2}"#,
            ),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(uploaded["id"].as_str().expect("id").starts_with("visual-"));
    assert_eq!(uploaded["cardRevision"], revision);
    assert_eq!(uploaded["artworkAssetId"], asset_id);
    assert_eq!(
        uploaded["crop"],
        serde_json::json!({"focusX":0.25,"focusY":0.75,"zoom":2.0})
    );

    // An alternate identity for the same revision selects built-in Card art.
    let (status, system) = json_request(
        app.clone(),
        authed(
            "POST",
            "/api/card-artwork-identities",
            &token,
            identity_body(
                "Squire homage",
                &revision,
                Some("system:ember-squire"),
                CENTERED,
            ),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // Re-cropping and swapping art keep the bound revision.
    let identity_id = system["id"].as_str().expect("id");
    let (status, updated) = json_request(
        app.clone(),
        authed(
            "PATCH",
            &format!("/api/card-artwork-identities/{identity_id}"),
            &token,
            format!(
                r#"{{"name":"Squire homage","artworkAssetId":"{asset_id}","crop":{{"focusX":1,"focusY":0,"zoom":4}}}}"#
            ),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(updated["cardRevision"], revision);
    assert_eq!(updated["artworkAssetId"], asset_id);

    let (_, library) = json_request(
        app.clone(),
        authed("GET", "/api/card-artwork", &token, Body::empty()),
    )
    .await;
    assert_eq!(
        library["identities"],
        serde_json::json!([uploaded, updated])
    );
    let (_, history_after) = json_request(
        app,
        authed(
            "GET",
            "/api/card-revisions/ash-duelist",
            &token,
            Body::empty(),
        ),
    )
    .await;
    assert_eq!(history_after, history_before);

    let _ = fs::remove_file(path);
}

#[tokio::test]
async fn artwork_identities_reject_unknown_revisions_assets_and_crops() {
    let path = test_db_path("card-artwork-rejections");
    let app = create_app(SqliteMatchStore::new(&path).expect("store should open"));
    let owner = register_test_account(app.clone(), "artwork-owner@example.com").await;
    let other = register_test_account(app.clone(), "artwork-other@example.com").await;
    let revision = publish_card(app.clone(), &owner).await;
    let (_, other_asset) =
        json_request(app.clone(), upload(&other, "image/png", PNG.to_vec())).await;
    let other_asset = other_asset["id"].as_str().expect("asset id");
    let missing_revision = serde_json::json!({
        "cardId": revision["cardId"],
        "revision": 2,
    });

    for (token, body, expected) in [
        (
            &owner,
            identity_body("Next", &missing_revision, None, CENTERED),
            StatusCode::NOT_FOUND,
        ),
        (
            &other,
            identity_body("Borrowed", &revision, None, CENTERED),
            StatusCode::NOT_FOUND,
        ),
        (
            &owner,
            identity_body("Foreign art", &revision, Some(other_asset), CENTERED),
            StatusCode::BAD_REQUEST,
        ),
        (
            &owner,
            identity_body(
                "Unknown art",
                &revision,
                Some("system:no-such-card"),
                CENTERED,
            ),
            StatusCode::BAD_REQUEST,
        ),
        (
            &owner,
            identity_body(
                "Off frame",
                &revision,
                None,
                r#"{"focusX":1.5,"focusY":0.5,"zoom":1}"#,
            ),
            StatusCode::BAD_REQUEST,
        ),
        (
            &owner,
            identity_body(
                "Too close",
                &revision,
                None,
                r#"{"focusX":0.5,"focusY":0.5,"zoom":5}"#,
            ),
            StatusCode::BAD_REQUEST,
        ),
        (
            &owner,
            identity_body("  ", &revision, None, CENTERED),
            StatusCode::BAD_REQUEST,
        ),
    ] {
        let (status, _) = json_request(
            app.clone(),
            authed("POST", "/api/card-artwork-identities", token, body),
        )
        .await;
        assert_eq!(status, expected);
    }

    let (_, identity) = json_request(
        app.clone(),
        authed(
            "POST",
            "/api/card-artwork-identities",
            &owner,
            identity_body("Text only", &revision, None, CENTERED),
        ),
    )
    .await;
    let identity_id = identity["id"].as_str().expect("id");
    let (status, _) = json_request(
        app,
        authed(
            "PATCH",
            &format!("/api/card-artwork-identities/{identity_id}"),
            &other,
            format!(r#"{{"name":"Taken","artworkAssetId":null,"crop":{CENTERED}}}"#),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let _ = fs::remove_file(path);
}
