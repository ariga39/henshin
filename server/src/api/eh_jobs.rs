use super::{
    eh,
    entries::{self, REPRESENTATIVE_VERSION_QUERY},
    err, now,
};
use crate::{
    app::{AppState, EhSettings},
    eh::GalleryRef,
};
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::HashSet, sync::Arc, time::Duration};
use tokio::sync::Notify;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct EhJobState {
    id: String,
    kind: String,
    status: String,
    total: usize,
    processed: usize,
    current_entry_id: Option<String>,
    current_title: Option<String>,
    results: Vec<EhJobResult>,
    cancel_requested: bool,
    started_at: i64,
    finished_at: Option<i64>,
    #[serde(skip, default = "new_cancel_signal")]
    cancel_signal: Arc<Notify>,
}

fn new_cancel_signal() -> Arc<Notify> {
    Arc::new(Notify::new())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EhJobResult {
    entry_id: String,
    version_id: Option<String>,
    title: String,
    kind: String,
    message: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct StartInput {
    kind: String,
    entry_ids: Vec<String>,
}

enum WorkItem {
    Lookup {
        entry_id: String,
    },
    Refresh {
        entry_id: String,
        version_id: String,
        gallery: GalleryRef,
    },
}

pub(super) async fn start(
    State(state): State<Arc<AppState>>,
    Json(input): Json<StartInput>,
) -> Response {
    if !matches!(input.kind.as_str(), "lookup" | "refresh") {
        return err(StatusCode::BAD_REQUEST, "kind must be lookup or refresh");
    }
    if input.entry_ids.is_empty() {
        return err(StatusCode::BAD_REQUEST, "entryIds must not be empty");
    }
    if state
        .eh_job
        .lock()
        .map(|job| job.as_ref().is_some_and(|job| job.status == "running"))
        .unwrap_or(false)
    {
        return err(StatusCode::CONFLICT, "an E-Hentai job is already running");
    }
    let mut seen = HashSet::new();
    let entry_ids = input
        .entry_ids
        .into_iter()
        .filter(|id| seen.insert(id.clone()))
        .collect::<Vec<_>>();
    let settings = match state.eh_settings.lock() {
        Ok(settings) => settings.clone(),
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "settings unavailable"),
    };
    let work = if input.kind == "lookup" {
        entry_ids
            .into_iter()
            .map(|entry_id| WorkItem::Lookup { entry_id })
            .collect::<Vec<_>>()
    } else {
        match eh::selected_refresh_versions(&state, &entry_ids) {
            Ok(items) => items
                .into_iter()
                .map(|(version_id, entry_id, gallery)| WorkItem::Refresh {
                    entry_id,
                    version_id,
                    gallery,
                })
                .collect(),
            Err(error) => return err(StatusCode::INTERNAL_SERVER_ERROR, error),
        }
    };
    let job = EhJobState {
        id: uuid::Uuid::new_v4().to_string(),
        kind: input.kind,
        status: "running".into(),
        total: work.len(),
        processed: 0,
        current_entry_id: None,
        current_title: None,
        results: Vec::new(),
        cancel_requested: false,
        started_at: now(),
        finished_at: None,
        cancel_signal: new_cancel_signal(),
    };
    {
        let mut current = match state.eh_job.lock() {
            Ok(current) => current,
            Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "job state unavailable"),
        };
        if current.as_ref().is_some_and(|job| job.status == "running") {
            return err(StatusCode::CONFLICT, "an E-Hentai job is already running");
        }
        *current = Some(job.clone());
    }
    let task_state = state.clone();
    let settings_for_job = settings.clone();
    let job_id = job.id.clone();
    tokio::spawn(async move {
        run_job(task_state, job_id, work, settings_for_job).await;
    });
    (StatusCode::ACCEPTED, Json(json!({"job":job}))).into_response()
}

pub(super) async fn current(State(state): State<Arc<AppState>>) -> Response {
    let job = match state.eh_job.lock() {
        Ok(job) => job.clone(),
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "job state unavailable"),
    };
    Json(json!({"job":job})).into_response()
}

pub(super) async fn cancel(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> Response {
    let (job, cancel_signal) = {
        let mut current = match state.eh_job.lock() {
            Ok(current) => current,
            Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "job state unavailable"),
        };
        let Some(job) = current.as_mut().filter(|job| job.id == id) else {
            return err(StatusCode::NOT_FOUND, "job not found");
        };
        if job.status != "running" {
            return err(StatusCode::CONFLICT, "job is already terminal");
        }
        job.cancel_requested = true;
        (job.clone(), job.cancel_signal.clone())
    };
    cancel_signal.notify_one();
    (StatusCode::ACCEPTED, Json(json!({"job":job}))).into_response()
}

async fn run_job(state: Arc<AppState>, id: String, work: Vec<WorkItem>, settings: EhSettings) {
    let interval = Duration::from_secs(settings.interval as u64);
    let mut terminal = "completed";
    for (index, item) in work.iter().enumerate() {
        if cancel_requested(&state, &id) {
            terminal = "cancelled";
            break;
        }
        let (entry_id, version_id, title, result, block) = match item {
            WorkItem::Lookup { entry_id } => {
                set_current(&state, &id, entry_id, entry_id);
                match representative_id(&state, entry_id) {
                    Ok(version_id) => {
                        let title = displayed_title_for_version(&state, &version_id)
                            .unwrap_or_else(|| entry_id.clone());
                        set_current(&state, &id, entry_id, &title);
                        let outcome = eh::eh_lookup_job(
                            state.clone(),
                            version_id.clone(),
                            settings.clone(),
                            id.clone(),
                        )
                        .await;
                        let response = match outcome {
                            eh::EhLookupJobOutcome::Completed(response) => response,
                            eh::EhLookupJobOutcome::Cancelled => {
                                terminal = "cancelled";
                                break;
                            }
                            eh::EhLookupJobOutcome::CommittedMatch => {
                                record_result(
                                    &state,
                                    &id,
                                    entry_id.clone(),
                                    EhJobResult {
                                        entry_id: entry_id.clone(),
                                        version_id: Some(version_id.clone()),
                                        title: title.clone(),
                                        kind: "matched".into(),
                                        message: None,
                                    },
                                );
                                terminal = "cancelled";
                                break;
                            }
                        };
                        let status = response.status().as_u16();
                        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
                            .await
                            .unwrap_or_default();
                        let value: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
                        let message = value
                            .get("error")
                            .and_then(Value::as_str)
                            .or_else(|| value.pointer("/entry/ehError").and_then(Value::as_str))
                            .map(str::to_owned);
                        let display_title = value
                            .pointer("/entry/effectiveTitle")
                            .and_then(Value::as_str)
                            .or_else(|| value.pointer("/entry/title").and_then(Value::as_str))
                            .unwrap_or(&title)
                            .to_owned();
                        let kind = if !matches!(status, 200..=299) {
                            "failed"
                        } else if value.get("autoBound").and_then(Value::as_bool) == Some(true) {
                            "matched"
                        } else if value.get("refreshedBinding").and_then(Value::as_bool)
                            == Some(true)
                        {
                            "refreshed"
                        } else if value
                            .get("candidates")
                            .and_then(Value::as_array)
                            .is_some_and(|items| !items.is_empty())
                        {
                            "matched"
                        } else {
                            "no-match"
                        };
                        let block = message.as_deref().is_some_and(eh::is_explicit_block);
                        (
                            entry_id.clone(),
                            Some(version_id),
                            display_title,
                            EhJobResult {
                                entry_id: entry_id.clone(),
                                version_id: None,
                                title: String::new(),
                                kind: kind.into(),
                                message,
                            },
                            block,
                        )
                    }
                    Err(message) => (
                        entry_id.clone(),
                        None,
                        entry_id.clone(),
                        EhJobResult {
                            entry_id: entry_id.clone(),
                            version_id: None,
                            title: String::new(),
                            kind: "failed".into(),
                            message: Some(message),
                        },
                        false,
                    ),
                }
            }
            WorkItem::Refresh {
                entry_id,
                version_id,
                gallery,
            } => {
                let title = displayed_title_for_version(&state, version_id)
                    .unwrap_or_else(|| entry_id.clone());
                set_current(&state, &id, entry_id, &title);
                if cancel_requested(&state, &id) {
                    terminal = "cancelled";
                    break;
                }
                let result = eh::refresh_bound_version(
                    &state,
                    version_id,
                    gallery,
                    settings.additional_tags,
                )
                .await;
                let (kind, message) = match result {
                    Ok(Ok(())) => ("refreshed", None),
                    Ok(Err(message)) => ("failed", Some(message)),
                    Err(message) => ("failed", Some(message)),
                };
                let block = message.as_deref().is_some_and(eh::is_explicit_block);
                (
                    entry_id.clone(),
                    Some(version_id.clone()),
                    title.clone(),
                    EhJobResult {
                        entry_id: entry_id.clone(),
                        version_id: Some(version_id.clone()),
                        title,
                        kind: kind.into(),
                        message,
                    },
                    block,
                )
            }
        };
        let mut result = result;
        result.version_id = version_id;
        result.title = title;
        record_result(&state, &id, entry_id, result);
        if block {
            terminal = "blocked";
            break;
        }
        if cancel_requested(&state, &id) {
            terminal = "cancelled";
            break;
        }
        if index + 1 < work.len()
            && !interval.is_zero()
            && wait_or_cancel(&state, &id, interval).await
        {
            terminal = "cancelled";
            break;
        }
    }
    finish(&state, &id, terminal);
}

fn representative_id(state: &AppState, book_id: &str) -> Result<String, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "database unavailable".to_string())?;
    conn.query_row(REPRESENTATIVE_VERSION_QUERY, [book_id], |row| row.get(0))
        .map_err(|error| match error {
            rusqlite::Error::QueryReturnedNoRows => "entry not found".to_string(),
            error => error.to_string(),
        })
}

fn displayed_title_for_version(state: &AppState, version_id: &str) -> Option<String> {
    entries::entry_value(state, version_id)
        .ok()?
        .get("effectiveTitle")?
        .as_str()
        .map(str::to_owned)
}

pub(super) fn cancel_requested(state: &AppState, id: &str) -> bool {
    state
        .eh_job
        .lock()
        .ok()
        .and_then(|job| {
            job.as_ref()
                .filter(|job| job.id == id)
                .map(|job| job.cancel_requested)
        })
        .unwrap_or(false)
}

fn set_current(state: &AppState, id: &str, entry_id: &str, title: &str) {
    if let Ok(mut job) = state.eh_job.lock() {
        if let Some(job) = job.as_mut().filter(|job| job.id == id) {
            job.current_entry_id = Some(entry_id.to_owned());
            job.current_title = Some(title.to_owned());
        }
    }
}

fn record_result(state: &AppState, id: &str, entry_id: String, result: EhJobResult) {
    if let Ok(mut job) = state.eh_job.lock() {
        if let Some(job) = job.as_mut().filter(|job| job.id == id) {
            job.results.push(result);
            job.processed += 1;
            job.current_entry_id = Some(entry_id);
        }
    }
}

fn finish(state: &AppState, id: &str, status: &str) {
    if let Ok(mut job) = state.eh_job.lock() {
        if let Some(job) = job.as_mut().filter(|job| job.id == id) {
            job.status = status.to_owned();
            job.finished_at = Some(now());
            job.current_entry_id = None;
            job.current_title = None;
        }
    }
}

async fn wait_or_cancel(state: &AppState, id: &str, interval: Duration) -> bool {
    let signal = state.eh_job.lock().ok().and_then(|job| {
        job.as_ref()
            .filter(|job| job.id == id)
            .map(|job| job.cancel_signal.clone())
    });
    let Some(signal) = signal else {
        return true;
    };
    let notified = signal.notified();
    tokio::pin!(notified);
    if cancel_requested(state, id) {
        return true;
    }
    tokio::select! {
        _ = tokio::time::sleep(interval) => false,
        _ = &mut notified => cancel_requested(state, id),
    }
}
