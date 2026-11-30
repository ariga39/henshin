use super::{err, now};
use crate::{app::AppState, roots, scanner};
use axum::{
    Json,
    body::Body,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::Arc;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct RootInput {
    label: String,
    server_path: String,
    #[serde(default)]
    exclusions: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RootResponse {
    id: String,
    label: String,
    server_path: String,
    exclusions: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    created_at: Option<i64>,
}

pub(super) async fn create_root(
    State(s): State<Arc<AppState>>,
    Json(input): Json<RootInput>,
) -> Response {
    let conn = match s.db.lock() {
        Ok(c) => c,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"),
    };
    let path = match roots::validate(&input.server_path, &s.data_dir, &conn, None) {
        Ok(p) => p,
        Err(e) => return err(StatusCode::BAD_REQUEST, e),
    };
    let id = uuid::Uuid::new_v4().to_string();
    let exclusions = serde_json::to_string(&input.exclusions).unwrap_or_else(|_| "[]".into());
    let root = RootResponse {
        id,
        label: input.label,
        server_path: path.to_string_lossy().into_owned(),
        exclusions: input.exclusions,
        created_at: Some(now()),
    };
    match conn.execute(
        "INSERT INTO roots(id,label,server_path,exclusions_json,created_at) VALUES(?1,?2,?3,?4,?5)",
        params![
            root.id,
            root.label,
            root.server_path,
            exclusions,
            root.created_at
        ],
    ) {
        Ok(_) => (StatusCode::CREATED, Json(root)).into_response(),
        Err(e) => err(StatusCode::BAD_REQUEST, e.to_string()),
    }
}
pub(super) async fn list_roots(State(s): State<Arc<AppState>>) -> Response {
    let conn = match s.db.lock() {
        Ok(c) => c,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"),
    };
    let mut statement = match conn.prepare(
        "SELECT id,label,server_path,exclusions_json,created_at FROM roots ORDER BY created_at,id",
    ) {
        Ok(statement) => statement,
        Err(e) => return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    };
    let roots = statement
        .query_map([], |row| {
            let exclusions: String = row.get(3)?;
            Ok(RootResponse {
                id: row.get(0)?,
                label: row.get(1)?,
                server_path: row.get(2)?,
                exclusions: serde_json::from_str(&exclusions).unwrap_or_default(),
                created_at: Some(row.get(4)?),
            })
        })
        .and_then(|rows| rows.collect::<rusqlite::Result<Vec<_>>>());
    match roots {
        Ok(roots) => Json(json!({"roots": roots})).into_response(),
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct RootPatch {
    label: Option<String>,
    server_path: Option<String>,
    exclusions: Option<Vec<String>>,
}
pub(super) async fn update_root(
    State(s): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(input): Json<RootPatch>,
) -> Response {
    let conn = match s.db.lock() {
        Ok(c) => c,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"),
    };
    let existing = conn
        .query_row(
            "SELECT label,server_path,exclusions_json FROM roots WHERE id=?1",
            [&id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            },
        )
        .optional();
    let Ok(Some((old_label, path, old_exclusions))) = existing else {
        return err(StatusCode::NOT_FOUND, "root not found");
    };
    let label = input.label.unwrap_or(old_label);
    let path = match input.server_path {
        Some(path) => match roots::validate(&path, &s.data_dir, &conn, Some(&id)) {
            Ok(path) => path.to_string_lossy().into_owned(),
            Err(error) => return err(StatusCode::BAD_REQUEST, error),
        },
        None => path,
    };
    let exclusions = input
        .exclusions
        .unwrap_or_else(|| serde_json::from_str(&old_exclusions).unwrap_or_default());
    let exclusions_json = serde_json::to_string(&exclusions).unwrap_or(old_exclusions);
    match conn.execute(
        "UPDATE roots SET label=?1,server_path=?2,exclusions_json=?3 WHERE id=?4",
        params![label, path, exclusions_json, id],
    ) {
        Ok(_) => Json(RootResponse {
            id,
            label,
            server_path: path,
            exclusions,
            created_at: None,
        })
        .into_response(),
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}
pub(super) async fn delete_root(
    State(s): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Response {
    let conn = match s.db.lock() {
        Ok(c) => c,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"),
    };
    let has_entries = match conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM versions WHERE root_id=?1)",
        [&id],
        |row| row.get::<_, bool>(0),
    ) {
        Ok(has_entries) => has_entries,
        Err(e) => return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    };
    if has_entries {
        return err(
            StatusCode::CONFLICT,
            "Cannot delete a root that already has indexed books. Henshin keeps populated roots to preserve your library edits and history; you can edit its label or excluded folders instead.",
        );
    }
    match conn.execute("DELETE FROM roots WHERE id=?1", [id]) {
        Ok(0) => err(StatusCode::NOT_FOUND, "root not found"),
        Ok(_) => (StatusCode::NO_CONTENT, Body::empty()).into_response(),
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}
pub(super) async fn scan_root(State(s): State<Arc<AppState>>, Path(id): Path<String>) -> Response {
    match scanner::start(s, id) {
        Ok(scan) => (StatusCode::ACCEPTED, Json(scan)).into_response(),
        Err(e) => err(
            if e == "root not found" {
                StatusCode::NOT_FOUND
            } else if e == "scan already running" {
                StatusCode::CONFLICT
            } else {
                StatusCode::INTERNAL_SERVER_ERROR
            },
            e,
        ),
    }
}
pub(super) async fn list_scans(State(s): State<Arc<AppState>>) -> Json<Value> {
    let scans = s
        .scans
        .lock()
        .map(|m| m.values().cloned().collect::<Vec<_>>())
        .unwrap_or_default();
    Json(json!({"scans":scans}))
}
