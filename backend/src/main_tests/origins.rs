use super::*;
use axum::http::header::{ACCESS_CONTROL_ALLOW_ORIGIN, ORIGIN, VARY};

const LISTED: &str = "https://play.example.com";
const FOREIGN: &str = "https://elsewhere.example.com";

fn app(name: &str) -> Router {
    let store = SqliteMatchStore::new(test_db_path(name)).expect("store should open");
    crate::routes::create_app(store, &LISTED.parse().expect("origin should parse"))
}

async fn allowed_origin(method: &str, origin: &str) -> Option<String> {
    let response = app("origins-http")
        .oneshot(
            Request::builder()
                .method(method)
                .uri("/api/catalog/cards")
                .header(ORIGIN, origin)
                .header("access-control-request-method", "GET")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert!(response.headers().contains_key(VARY));
    let header = response.headers().get(ACCESS_CONTROL_ALLOW_ORIGIN)?;
    Some(header.to_str().unwrap().to_owned())
}

#[tokio::test]
async fn only_a_listed_origin_may_read_responses() {
    for method in ["GET", "OPTIONS"] {
        assert_eq!(
            allowed_origin(method, LISTED).await.as_deref(),
            Some(LISTED)
        );
        assert_eq!(allowed_origin(method, FOREIGN).await, None);
    }
}

/// The status line of a real upgrade request. `oneshot` cannot upgrade a connection.
async fn websocket_status(origin: Option<&str>) -> String {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let app = app("origins-ws");
    let (status, created) = json_request(
        app.clone(),
        Request::builder()
            .method("POST")
            .uri("/api/shared-matches")
            .header("content-type", "application/json")
            .body(Body::from(r#"{"heroType":"runekeeper"}"#))
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let match_id = created["matchId"].as_str().unwrap();
    let seat_token = seat_token_from_url(created["playerSeatUrl"].as_str().unwrap());
    let server = tokio::spawn(axum::serve(listener, app).into_future());
    let origin = origin.map_or(String::new(), |origin| {
        format!(
            "Origin: {}\r\n",
            origin.replace("{server}", &address.to_string())
        )
    });
    let mut stream = tokio::net::TcpStream::connect(address).await.unwrap();
    stream
        .write_all(
            format!(
                "GET /api/shared-matches/{match_id}/seats/{seat_token}/ws HTTP/1.1\r\nHost: {address}\r\n\
                 {origin}Connection: Upgrade\r\nUpgrade: websocket\r\n\
                 Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n"
            )
            .as_bytes(),
        )
        .await
        .unwrap();
    let mut head = [0; 12];
    stream.read_exact(&mut head).await.unwrap();
    server.abort();
    String::from_utf8(head.to_vec()).unwrap()
}

#[tokio::test]
async fn a_websocket_opens_only_for_the_own_page_or_a_listed_origin() {
    for origin in [None, Some("http://{server}"), Some(LISTED)] {
        assert_eq!(websocket_status(origin).await, "HTTP/1.1 101", "{origin:?}");
    }
    for origin in [FOREIGN, "http://127.0.0.1:1", "null"] {
        assert_eq!(
            websocket_status(Some(origin)).await,
            "HTTP/1.1 403",
            "{origin}"
        );
    }
}
