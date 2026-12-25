use std::error::Error;
use std::process::ExitCode;

use backend::config::ServerConfig;
use backend::match_store::SqliteMatchStore;
use backend::routes::{create_app, frontend_files};

#[tokio::main]
async fn main() -> ExitCode {
    match run().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("backend stopped: {error}");
            ExitCode::FAILURE
        }
    }
}

async fn run() -> Result<(), Box<dyn Error>> {
    let config = ServerConfig::from_environment()?;
    let store = SqliteMatchStore::new(&config.database_path)
        .map_err(|error| format!("match database {:?}: {error}", config.database_path))?;
    let app = create_app(store, &config.allowed_origins)
        .fallback_service(frontend_files(&config.frontend_dir));
    let listener = tokio::net::TcpListener::bind(config.listen)
        .await
        .map_err(|error| format!("cannot listen on {}: {error}", config.listen))?;

    println!("backend listening on http://{}", listener.local_addr()?);
    axum::serve(listener, app).await?;
    Ok(())
}
