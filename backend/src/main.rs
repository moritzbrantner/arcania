use std::net::SocketAddr;

use axum::Router;
use backend::match_store::SqliteMatchStore;
use backend::routes::create_app;

#[tokio::main]
async fn main() {
    let store = SqliteMatchStore::from_environment().expect("match database should open");
    let app = create_app(store);
    serve(app).await;
}

async fn serve(app: Router) {
    let port = std::env::var("PORT").map_or(4000, |value| {
        value
            .parse::<u16>()
            .expect("PORT should be a TCP port number")
    });
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("backend port should be available");

    println!("backend listening on http://{addr}");
    axum::serve(listener, app).await.expect("server should run");
}
