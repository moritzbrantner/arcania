use super::card_pack_transfers::pack_document;
use super::card_transfers::{publish_transfer_fixture, transfer_request};
use super::*;
use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";
const OTHER_PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDRother";
const EXPORT: &str = "/api/card-pack-transfers/duelists/1";
const PREVIEW: &str = "/api/card-pack-transfers/preview";
const IMPORT: &str = "/api/card-pack-transfers/import";

async fn upload_png(app: Router, token: &str, bytes: &[u8]) -> String {
    let (status, asset) = json_request(
        app,
        Request::builder()
            .method("POST")
            .uri("/api/card-artwork")
            .header("authorization", format!("Bearer {token}"))
            .header("content-type", "image/png")
            .body(Body::from(bytes.to_vec()))
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    asset["id"].as_str().unwrap().to_string()
}

async fn artwork_library(app: Router, token: &str) -> serde_json::Value {
    let (status, library) = transfer_request(app, token, "GET", "/api/card-artwork", None).await;
    assert_eq!(status, StatusCode::OK);
    library
}

async fn served_bytes(app: Router, path: &str) -> Vec<u8> {
    let response = app
        .oneshot(Request::builder().uri(path).body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap()
        .to_vec()
}

/// Installs the `duelists` pack for a new owner and gives its custom Card two artwork identities.
async fn owner_with_artwork(
    app: Router,
    email: &str,
) -> (String, serde_json::Value, serde_json::Value) {
    let owner = register_test_account(app.clone(), email).await;
    let (_, published) = publish_transfer_fixture(app.clone(), &owner).await;
    let document = pack_document(&published["revision"]);
    let (status, _) =
        transfer_request(app.clone(), &owner, "POST", IMPORT, Some(document.clone())).await;
    assert_eq!(status, StatusCode::OK);
    let asset_id = upload_png(app.clone(), &owner, PNG).await;
    let revision = &published["revision"]["id"];
    for (name, asset, crop) in [
        (
            "Ember portrait",
            serde_json::json!(asset_id),
            serde_json::json!({"focusX": 0.25, "focusY": 0.75, "zoom": 2}),
        ),
        (
            "Squire homage",
            serde_json::json!("system:ember-squire"),
            serde_json::json!({"focusX": 0.5, "focusY": 0.5, "zoom": 1}),
        ),
    ] {
        let (status, _) = transfer_request(
            app.clone(),
            &owner,
            "POST",
            "/api/card-artwork-identities",
            Some(serde_json::json!({
                "name": name, "cardRevision": revision, "artworkAssetId": asset, "crop": crop
            })),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
    }
    (owner, published, document)
}

#[tokio::test]
async fn pack_artwork_round_trips_into_new_account_copies_and_is_idempotent() {
    let path = test_db_path("pack-artwork-roundtrip");
    let app = create_app(SqliteMatchStore::new(&path).unwrap());
    let (owner, published, plain) =
        owner_with_artwork(app.clone(), "pack-art-owner@example.com").await;
    let recipient = register_test_account(app.clone(), "pack-art-recipient@example.com").await;

    let (status, exported) = transfer_request(app.clone(), &owner, "GET", EXPORT, None).await;
    assert_eq!(status, StatusCode::OK);
    let owner_library = artwork_library(app.clone(), &owner).await;
    let artwork = &exported["artwork"];
    assert_eq!(artwork["identities"].as_array().unwrap().len(), 2);
    for identity in artwork["identities"].as_array().unwrap() {
        assert_eq!(identity["cardRevision"], published["revision"]["id"]);
        assert!(
            owner_library["identities"]
                .as_array()
                .unwrap()
                .iter()
                .any(|local| local["id"] == identity["id"])
        );
    }
    let asset = &artwork["assets"][0];
    assert_eq!(asset["id"], owner_library["assets"][0]["id"]);
    assert_eq!(asset["mediaType"], "image/png");
    assert_eq!(BASE64.decode(asset["data"].as_str().unwrap()).unwrap(), PNG);
    let mut without_artwork = exported.clone();
    without_artwork.as_object_mut().unwrap().remove("artwork");
    assert_eq!(without_artwork, plain);

    let (status, preview) = transfer_request(
        app.clone(),
        &recipient,
        "POST",
        PREVIEW,
        Some(exported.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(preview["cards"][0]["status"], "newRevision");
    for entry in preview["artwork"]["identities"]
        .as_array()
        .unwrap()
        .iter()
        .chain(preview["artwork"]["assets"].as_array().unwrap())
    {
        assert_eq!(entry["status"], "new");
    }
    assert_eq!(
        artwork_library(app.clone(), &recipient).await,
        serde_json::json!({"assets": [], "identities": []})
    );

    let (status, installed) = transfer_request(
        app.clone(),
        &recipient,
        "POST",
        IMPORT,
        Some(exported.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(installed, preview);
    let library = artwork_library(app.clone(), &recipient).await;
    let local_asset = &library["assets"][0];
    assert_ne!(local_asset["id"], asset["id"]);
    assert_eq!(
        served_bytes(app.clone(), local_asset["path"].as_str().unwrap()).await,
        PNG
    );
    let identities = library["identities"].as_array().unwrap();
    assert_eq!(identities.len(), 2);
    for identity in identities {
        assert!(
            artwork["identities"]
                .as_array()
                .unwrap()
                .iter()
                .all(|incoming| incoming["id"] != identity["id"])
        );
        assert_eq!(identity["cardRevision"], published["revision"]["id"]);
    }
    assert!(
        identities
            .iter()
            .any(|identity| identity["artworkAssetId"] == local_asset["id"]
                && identity["name"] == "Ember portrait")
    );
    assert!(identities.iter().any(
        |identity| identity["artworkAssetId"] == "system:ember-squire"
            && identity["name"] == "Squire homage"
    ));

    for token in [&recipient, &owner] {
        let (status, repeated) =
            transfer_request(app.clone(), token, "POST", IMPORT, Some(exported.clone())).await;
        assert_eq!(status, StatusCode::OK);
        for entry in repeated["artwork"]["identities"]
            .as_array()
            .unwrap()
            .iter()
            .chain(repeated["artwork"]["assets"].as_array().unwrap())
        {
            assert_eq!(entry["status"], "alreadyPresent");
        }
    }
    assert_eq!(artwork_library(app.clone(), &recipient).await, library);
    assert_eq!(artwork_library(app, &owner).await, owner_library);

    let reopened = create_app(SqliteMatchStore::new(&path).unwrap());
    let (status, reexported) = transfer_request(reopened, &recipient, "GET", EXPORT, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(reexported, exported);
    let _ = fs::remove_file(path);
}

#[tokio::test]
async fn artwork_conflicts_reject_the_installation_without_changing_existing_visuals() {
    let path = test_db_path("pack-artwork-conflicts");
    let app = create_app(SqliteMatchStore::new(&path).unwrap());
    let (owner, _, _) = owner_with_artwork(app.clone(), "pack-art-source@example.com").await;
    let recipient = register_test_account(app.clone(), "pack-art-editor@example.com").await;
    let (_, exported) = transfer_request(app.clone(), &owner, "GET", EXPORT, None).await;
    let (status, _) = transfer_request(
        app.clone(),
        &recipient,
        "POST",
        IMPORT,
        Some(exported.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // The recipient re-crops its installed copy; the source's identity stays unchanged.
    let library = artwork_library(app.clone(), &recipient).await;
    let edited = library["identities"]
        .as_array()
        .unwrap()
        .iter()
        .find(|identity| identity["name"] == "Squire homage")
        .unwrap();
    let (status, _) = transfer_request(
        app.clone(),
        &recipient,
        "PATCH",
        &format!(
            "/api/card-artwork-identities/{}",
            edited["id"].as_str().unwrap()
        ),
        Some(serde_json::json!({
            "name": "Squire homage", "artworkAssetId": "system:ember-squire",
            "crop": {"focusX": 0, "focusY": 1, "zoom": 3}
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let library = artwork_library(app.clone(), &recipient).await;

    let mut incoming = exported.clone();
    incoming["artwork"]["assets"][0]["data"] = serde_json::json!(BASE64.encode(OTHER_PNG));
    let mut extra = incoming["artwork"]["identities"][0].clone();
    extra["id"] = serde_json::json!("visual-new-alternate");
    extra["artworkAssetId"] = serde_json::Value::Null;
    incoming["artwork"]["identities"]
        .as_array_mut()
        .unwrap()
        .push(extra);
    let (status, preview) = transfer_request(
        app.clone(),
        &recipient,
        "POST",
        PREVIEW,
        Some(incoming.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        preview["artwork"]["assets"][0]["status"],
        "identityConflict"
    );
    let statuses: Vec<_> = preview["artwork"]["identities"]
        .as_array()
        .unwrap()
        .iter()
        .map(|identity| identity["status"].as_str().unwrap())
        .collect();
    assert!(statuses.contains(&"identityConflict"));
    assert_eq!(statuses.last(), Some(&"new"));

    for document in [incoming, exported] {
        let (status, _) =
            transfer_request(app.clone(), &recipient, "POST", IMPORT, Some(document)).await;
        assert_eq!(status, StatusCode::CONFLICT);
    }
    assert_eq!(artwork_library(app.clone(), &recipient).await, library);
    let local_asset = library["assets"][0]["path"].as_str().unwrap().to_string();
    assert_eq!(served_bytes(app, &local_asset).await, PNG);
    let _ = fs::remove_file(path);
}

#[tokio::test]
async fn pack_artwork_with_missing_or_foreign_references_is_rejected() {
    let path = test_db_path("pack-artwork-invalid");
    let app = create_app(SqliteMatchStore::new(&path).unwrap());
    let (owner, _, _) = owner_with_artwork(app.clone(), "pack-art-invalid@example.com").await;
    let recipient = register_test_account(app.clone(), "pack-art-invalid-to@example.com").await;
    let (_, exported) = transfer_request(app.clone(), &owner, "GET", EXPORT, None).await;
    let uploaded = exported["artwork"]["identities"]
        .as_array()
        .unwrap()
        .iter()
        .position(|identity| {
            !identity["artworkAssetId"]
                .as_str()
                .unwrap()
                .starts_with("system:")
        })
        .unwrap();

    let mut invalid = Vec::new();
    let mut missing_asset = exported.clone();
    missing_asset["artwork"]["assets"] = serde_json::json!([]);
    invalid.push(missing_asset);
    let mut foreign_revision = exported.clone();
    foreign_revision["artwork"]["identities"][0]["cardRevision"] =
        serde_json::json!({"cardId": "custom-elsewhere", "revision": 1});
    invalid.push(foreign_revision);
    let mut unused_asset = exported.clone();
    unused_asset["artwork"]["identities"][uploaded]["artworkAssetId"] = serde_json::Value::Null;
    invalid.push(unused_asset);
    let mut not_an_image = exported.clone();
    not_an_image["artwork"]["assets"][0]["data"] = serde_json::json!(BASE64.encode(b"GIF89a"));
    invalid.push(not_an_image);
    let mut not_base64 = exported.clone();
    not_base64["artwork"]["assets"][0]["data"] = serde_json::json!("%%%");
    invalid.push(not_base64);
    let mut bad_crop = exported.clone();
    bad_crop["artwork"]["identities"][0]["crop"]["zoom"] = serde_json::json!(9);
    invalid.push(bad_crop);
    let mut unknown_system_art = exported.clone();
    unknown_system_art["artwork"]["identities"][1 - uploaded]["artworkAssetId"] =
        serde_json::json!("system:not-a-card");
    invalid.push(unknown_system_art);
    let mut duplicate = exported.clone();
    let copy = duplicate["artwork"]["identities"][0].clone();
    duplicate["artwork"]["identities"]
        .as_array_mut()
        .unwrap()
        .push(copy);
    invalid.push(duplicate);
    let mut unknown_field = exported.clone();
    unknown_field["artwork"]["futureLayers"] = serde_json::json!([]);
    invalid.push(unknown_field);

    for document in invalid {
        for uri in [PREVIEW, IMPORT] {
            let (status, _) =
                transfer_request(app.clone(), &recipient, "POST", uri, Some(document.clone()))
                    .await;
            assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{document}");
        }
    }
    let (status, _) = transfer_request(app.clone(), &recipient, "GET", EXPORT, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(
        artwork_library(app, &recipient).await,
        serde_json::json!({"assets": [], "identities": []})
    );
    let _ = fs::remove_file(path);
}
