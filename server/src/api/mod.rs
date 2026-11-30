use crate::app::AppState;
use axum::{
    Json, Router,
    extract::{Request, State},
    http::{StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::get,
};
use serde_json::{Value, json};
use std::{
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};
mod covers;
mod eh;
pub(crate) mod eh_jobs;
mod entries;
mod roots;
mod settings;
pub fn router(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/api/health", get(health))
        .route(
            "/api/settings/eh",
            get(settings::get_eh_settings).put(settings::put_eh_settings),
        )
        .route(
            "/api/roots",
            get(roots::list_roots).post(roots::create_root),
        )
        .route(
            "/api/roots/{id}",
            axum::routing::patch(roots::update_root).delete(roots::delete_root),
        )
        .route(
            "/api/roots/{id}/scan",
            axum::routing::post(roots::scan_root),
        )
        .route("/api/scans", get(roots::list_scans))
        .route("/api/entries", get(entries::list_entries))
        .route(
            "/api/entries/{id}",
            get(entries::get_entry).patch(entries::patch_entry),
        )
        .route(
            "/api/entries/{id}/versions",
            axum::routing::post(entries::attach_version),
        )
        .route(
            "/api/versions/{id}/eh-lookup",
            axum::routing::post(eh::eh_lookup),
        )
        .route(
            "/api/versions/{id}/eh-bind",
            axum::routing::post(eh::eh_bind).delete(eh::eh_unbind),
        )
        .route(
            "/api/versions/{id}/eh-refresh",
            axum::routing::post(eh::eh_refresh),
        )
        .route("/api/tags", get(entries::list_tags))
        .route(
            "/api/entries/{id}/open",
            axum::routing::post(entries::open_entry),
        )
        .route(
            "/api/entries/{id}/eh-lookup",
            axum::routing::post(eh::eh_lookup_book),
        )
        .route(
            "/api/entries/{id}/eh-bind",
            axum::routing::post(eh::eh_bind_book),
        )
        .route(
            "/api/entries/{id}/eh-refresh",
            axum::routing::post(eh::eh_refresh_book),
        )
        .route(
            "/api/eh/jobs",
            axum::routing::post(eh_jobs::start).get(eh_jobs::current),
        )
        .route(
            "/api/eh/jobs/{id}/cancel",
            axum::routing::post(eh_jobs::cancel),
        )
        .route("/api/covers/{key}", get(covers::get_cover))
        .layer(middleware::from_fn_with_state(state.clone(), auth))
        .with_state(state)
}
async fn auth(State(state): State<Arc<AppState>>, request: Request, next: Next) -> Response {
    let expected = format!("Bearer {}", state.token);
    let valid = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .is_some_and(|got| {
            got.as_bytes().len() == expected.len()
                && subtle::ConstantTimeEq::ct_eq(got.as_bytes(), expected.as_bytes()).into()
        });
    if valid {
        next.run(request).await
    } else {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({"error":"unauthorized"})),
        )
            .into_response()
    }
}
pub(super) fn err(status: StatusCode, message: impl Into<String>) -> Response {
    (status, Json(json!({"error":message.into()}))).into_response()
}
pub(super) fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}
async fn health(State(s): State<Arc<AppState>>) -> Json<Value> {
    Json(json!({"serverId":s.server_id,"version":env!("CARGO_PKG_VERSION")}))
}

#[cfg(test)]
mod tests;
