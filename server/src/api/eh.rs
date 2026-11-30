use super::{
    entries::{
        entry_value, entry_value_error_response, get_entry_response, representative_version_id,
    },
    err, now,
};
use crate::app::EhSettings;
use crate::eh as eh_client;
use crate::{app::AppState, eh::GalleryRef};
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use rusqlite::{OptionalExtension, params};
use serde::Deserialize;
use serde_json::json;
use std::sync::Arc;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct EhLookupInput {
    mode: Option<String>,
    query: Option<String>,
    include_expunged: Option<bool>,
    site: Option<String>,
    auto_bind: Option<bool>,
}

pub(super) async fn eh_lookup_book(
    State(s): State<Arc<AppState>>,
    Path(book_id): Path<String>,
    Json(input): Json<EhLookupInput>,
) -> Response {
    let version_id = match representative_version_id(&s, &book_id) {
        Ok(version_id) => version_id,
        Err(response) => return response,
    };
    eh_lookup(State(s), Path(version_id), Json(input)).await
}

pub(super) async fn eh_lookup(
    State(s): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(input): Json<EhLookupInput>,
) -> Response {
    eh_lookup_with_settings(s, id, input, None, None).await
}

pub(super) async fn eh_lookup_job(
    state: Arc<AppState>,
    version_id: String,
    settings: EhSettings,
    job_id: String,
) -> EhLookupJobOutcome {
    let mut job = EhLookupJobContext {
        state: state.clone(),
        id: job_id,
        cancelled: false,
        binding_committed: false,
    };
    let response = eh_lookup_with_settings(
        state,
        version_id,
        EhLookupInput {
            mode: Some("auto".into()),
            query: None,
            include_expunged: None,
            site: None,
            auto_bind: Some(true),
        },
        Some(settings),
        Some(&mut job),
    )
    .await;
    if job.cancelled {
        if job.binding_committed {
            EhLookupJobOutcome::CommittedMatch
        } else {
            EhLookupJobOutcome::Cancelled
        }
    } else {
        EhLookupJobOutcome::Completed(response)
    }
}

pub(super) enum EhLookupJobOutcome {
    Completed(Response),
    Cancelled,
    CommittedMatch,
}

struct EhLookupJobContext {
    state: Arc<AppState>,
    id: String,
    cancelled: bool,
    binding_committed: bool,
}

impl EhLookupJobContext {
    fn before_upstream_request(&mut self) -> bool {
        if super::eh_jobs::cancel_requested(&self.state, &self.id) {
            self.cancelled = true;
            return false;
        }
        true
    }

    fn current_search_credentials(&mut self) -> Result<Option<(Option<String>, bool)>, ()> {
        if !self.before_upstream_request() {
            return Ok(None);
        }
        self.state
            .eh_settings
            .lock()
            .map(|settings| {
                Some((
                    settings.cookie_header.clone(),
                    settings.send_cookies_to_e_hentai,
                ))
            })
            .map_err(|_| ())
    }
}

async fn eh_lookup_with_settings(
    s: Arc<AppState>,
    id: String,
    input: EhLookupInput,
    settings_override: Option<EhSettings>,
    mut job: Option<&mut EhLookupJobContext>,
) -> Response {
    let mode = input.mode.as_deref().unwrap_or("title");
    let settings_snapshot = if let Some(settings) = settings_override {
        settings
    } else {
        let settings = match s.eh_settings.lock() {
            Ok(v) => v,
            Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "settings unavailable"),
        };
        let site = input.site.as_deref().unwrap_or(&settings.site);
        if !matches!(site, "e-hentai.org" | "exhentai.org") {
            return err(
                StatusCode::BAD_REQUEST,
                "site must be e-hentai.org or exhentai.org",
            );
        }
        let mut copy = settings.clone();
        copy.site = site.to_owned();
        copy
    };
    let site = settings_snapshot.site.clone();
    let cookie = settings_snapshot.cookie_header.clone();
    if !matches!(mode, "title" | "cover" | "auto") {
        return err(
            StatusCode::BAD_REQUEST,
            "mode must be title, cover, or auto",
        );
    }
    let (
        title,
        mut cover_sha1,
        hash_version,
        cached_size,
        cached_mtime,
        artist,
        root_path,
        other_roots,
        relative_path,
        existing_binding,
    ) = {
        let conn = match s.db.lock() {
            Ok(c) => c,
            Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"),
        };
        match conn.query_row(
            "SELECT e.title,e.cover_sha1,e.cover_hash_version,e.file_size,e.file_mtime,e.root_id,e.relative_path,e.eh_gid,e.eh_token,e.eh_domain FROM versions e WHERE e.id=?1",
            [&id],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?, r.get::<_, i64>(2)?, r.get::<_, Option<u64>>(3)?, r.get::<_, Option<i64>>(4)?, r.get::<_, String>(5)?, r.get::<_, String>(6)?, r.get::<_, Option<String>>(7)?, r.get::<_, Option<String>>(8)?, r.get::<_, Option<String>>(9)?)),
        ) {
            Ok((title, hash, hash_version, cached_size, cached_mtime, root_id, relative, gid, token, domain)) => {
                let artist = conn.query_row("SELECT tag FROM version_tags WHERE version_id=?1 AND lower(tag) LIKE 'artist:%' UNION ALL SELECT tag FROM book_tags WHERE book_id=(SELECT book_id FROM versions WHERE id=?1) AND origin='local' AND lower(tag) LIKE 'artist:%' LIMIT 1", [&id], |r| r.get::<_,String>(0)).optional().ok().flatten();
                let root_path = match conn.query_row("SELECT server_path FROM roots WHERE id=?1",[&root_id],|r|r.get::<_,String>(0)) { Ok(path) => path, Err(error) => return err(StatusCode::INTERNAL_SERVER_ERROR,error.to_string()) };
                let mut roots_statement = match conn.prepare("SELECT server_path FROM roots WHERE id<>?1") { Ok(statement) => statement, Err(error) => return err(StatusCode::INTERNAL_SERVER_ERROR,error.to_string()) };
                let other_roots = match roots_statement.query_map([&root_id],|r|r.get::<_,String>(0)).and_then(|rows|rows.collect::<rusqlite::Result<Vec<_>>>()) { Ok(paths) => paths.into_iter().map(std::path::PathBuf::from).collect::<Vec<_>>(), Err(error) => return err(StatusCode::INTERNAL_SERVER_ERROR,error.to_string()) };
                let binding = gid.zip(token).zip(domain).map(|((gid,token),domain)| GalleryRef { gid,token,domain });
                (title, hash, hash_version, cached_size, cached_mtime, artist, root_path, other_roots, relative, binding)
            },
            Err(rusqlite::Error::QueryReturnedNoRows) => {
                return err(StatusCode::NOT_FOUND, "entry not found");
            }
            Err(e) => return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
        }
    };
    if mode == "auto" && input.auto_bind.unwrap_or(true) {
        if let Some(gallery) = existing_binding {
            if job
                .as_deref_mut()
                .is_some_and(|job| !job.before_upstream_request())
            {
                return err(StatusCode::CONFLICT, "job cancelled");
            }
            let result =
                s.eh.gdata_with_options(
                    std::slice::from_ref(&gallery),
                    settings_snapshot.additional_tags,
                )
                .await
                .into_iter()
                .next()
                .unwrap_or_else(|| Err("No metadata returned".into()));
            if let Err(error) = save_eh_result_data(&s, &id, &gallery, result, true) {
                return err(StatusCode::INTERNAL_SERVER_ERROR, error);
            }
            let entry = match entry_value(&s, &id) {
                Ok(entry) => entry,
                Err(error) => return entry_value_error_response(error),
            };
            return Json(json!({"mode":"auto","entry":entry,"candidates":[],"autoBound":false,"refreshedBinding":true})).into_response();
        }
    }
    if job.is_none() && site == "exhentai.org" && cookie.is_none() {
        return err(
            StatusCode::BAD_REQUEST,
            "ExHentai credentials are not configured. Configure login cookies before searching.",
        );
    }
    if mode == "cover" || (mode == "auto" && settings_snapshot.use_thumbnails) {
        let data_dir = s.data_dir.clone();
        let cached_hash = cover_sha1.clone();
        let lookup = tokio::task::spawn_blocking(move || {
            cached_lookup_cover_sha1(
                &root_path,
                &relative_path,
                &data_dir,
                &other_roots,
                hash_version,
                cached_size,
                cached_mtime,
                cached_hash,
            )
        })
        .await
        .ok();
        cover_sha1 = match lookup {
            Some(CoverHashLookup::Current(hash)) => Some(hash),
            Some(CoverHashLookup::Unavailable) if mode == "cover" => cover_sha1,
            _ => None,
        };
    }
    if mode == "auto" {
        let mut queries: Vec<(&str, String, bool)> = Vec::new();
        if settings_snapshot.use_thumbnails {
            if let Some(hash) = cover_sha1 {
                queries.push(("cover", hash, false));
            }
        }
        if settings_snapshot.search_gid {
            if let Some(gid) = eh_client::first_numeric_bracket(&title) {
                queries.push(("gid", gid, false));
            }
        }
        let mut title_query = format!("\"{}\"", title.replace('"', ""));
        if let Some(artist) = artist
            .and_then(|tag| tag.strip_prefix("artist:").map(str::to_owned))
            .filter(|artist| artist.is_ascii())
        {
            title_query.push_str(&format!(" artist:{artist}"));
        }
        if !settings_snapshot.language.is_empty() {
            title_query.push_str(&format!(" language:{}", settings_snapshot.language));
        }
        queries.push((
            "auto-title",
            title_query,
            settings_snapshot.include_expunged,
        ));
        for (search_mode, query, expunged) in queries {
            let (search_cookie, send_cookies_to_e_hentai) = if let Some(job) = job.as_deref_mut() {
                match job.current_search_credentials() {
                    Ok(Some(credentials)) => credentials,
                    Ok(None) => return err(StatusCode::CONFLICT, "job cancelled"),
                    Err(()) => {
                        return err(StatusCode::INTERNAL_SERVER_ERROR, "settings unavailable");
                    }
                }
            } else {
                (cookie.clone(), settings_snapshot.send_cookies_to_e_hentai)
            };
            if site == "exhentai.org" && search_cookie.is_none() {
                return err(
                    StatusCode::BAD_REQUEST,
                    "ExHentai credentials are not configured. Configure login cookies before searching.",
                );
            }
            match s
                .eh
                .lookup(
                    &site,
                    search_cookie.as_deref(),
                    search_mode,
                    &query,
                    expunged,
                    send_cookies_to_e_hentai,
                )
                .await
            {
                Ok(candidates) if !candidates.is_empty() => {
                    if job
                        .as_deref_mut()
                        .is_some_and(|job| !job.before_upstream_request())
                    {
                        return err(StatusCode::CONFLICT, "job cancelled");
                    }
                    if !input.auto_bind.unwrap_or(true) {
                        let entry = match entry_value(&s, &id) {
                            Ok(entry) => entry,
                            Err(error) => return entry_value_error_response(error),
                        };
                        return Json(json!({"mode":"auto","matchedBy":search_mode,"query":query,"entry":entry,"candidates":candidates,"autoBound":false})).into_response();
                    }
                    let Some(candidate) = candidates.first() else {
                        unreachable!()
                    };
                    let gallery = GalleryRef {
                        gid: candidate.gid.clone(),
                        token: candidate.token.clone(),
                        domain: candidate.domain.clone(),
                    };
                    let changed = {
                        let mut conn = match s.db.lock() {
                            Ok(conn) => conn,
                            Err(_) => {
                                return err(
                                    StatusCode::INTERNAL_SERVER_ERROR,
                                    "database unavailable",
                                );
                            }
                        };
                        let tx = match conn.transaction() {
                            Ok(tx) => tx,
                            Err(error) => {
                                return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string());
                            }
                        };
                        let changed = match tx.execute("UPDATE versions SET eh_gid=?2,eh_token=?3,eh_domain=?4,eh_bind_source='auto',eh_title=NULL,eh_title_jpn=NULL,eh_refreshed_at=NULL,eh_error=NULL,updated_at=?5 WHERE id=?1 AND eh_gid IS NULL AND eh_bind_source IS NULL",params![id,gallery.gid,gallery.token,gallery.domain,now()]) { Ok(changed) => changed, Err(error) => return err(StatusCode::INTERNAL_SERVER_ERROR,error.to_string()) };
                        if changed > 0 {
                            if let Err(error) =
                                tx.execute("DELETE FROM version_tags WHERE version_id=?1", [&id])
                            {
                                return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string());
                            }
                        }
                        if job
                            .as_deref_mut()
                            .is_some_and(|job| !job.before_upstream_request())
                        {
                            return err(StatusCode::CONFLICT, "job cancelled");
                        }
                        if let Err(error) = tx.commit() {
                            return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string());
                        }
                        if changed > 0 {
                            if let Some(job) = job.as_deref_mut() {
                                job.binding_committed = true;
                            }
                        }
                        changed
                    };
                    if changed == 0 {
                        let entry = match entry_value(&s, &id) {
                            Ok(entry) => entry,
                            Err(error) => return entry_value_error_response(error),
                        };
                        return Json(json!({"mode":"auto","matchedBy":search_mode,"query":query,"entry":entry,"candidates":candidates,"autoBound":false,"bindingChanged":true})).into_response();
                    }
                    if job
                        .as_deref_mut()
                        .is_some_and(|job| !job.before_upstream_request())
                    {
                        return err(StatusCode::CONFLICT, "job cancelled");
                    }
                    let result =
                        s.eh.gdata_with_options(
                            std::slice::from_ref(&gallery),
                            settings_snapshot.additional_tags,
                        )
                        .await
                        .into_iter()
                        .next()
                        .unwrap_or_else(|| Err("No metadata returned".into()));
                    if let Err(error) = save_eh_result_data(&s, &id, &gallery, result, true) {
                        return err(StatusCode::INTERNAL_SERVER_ERROR, error);
                    }
                    let entry = match entry_value(&s, &id) {
                        Ok(entry) => entry,
                        Err(error) => return entry_value_error_response(error),
                    };
                    return Json(json!({"mode":"auto","matchedBy":search_mode,"query":query,"entry":entry,"candidates":candidates,"autoBound":true})).into_response();
                }
                Ok(_) => {}
                Err((status, message)) => {
                    return err(
                        StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_GATEWAY),
                        message,
                    );
                }
            }
        }
        let entry = match entry_value(&s, &id) {
            Ok(entry) => entry,
            Err(error) => return entry_value_error_response(error),
        };
        return Json(
            json!({"mode":"auto","query":title,"entry":entry,"candidates":[],"autoBound":false}),
        )
        .into_response();
    }
    let query = if mode == "cover" {
        let Some(hash) = cover_sha1 else {
            return err(StatusCode::BAD_REQUEST, "entry has no cover SHA-1");
        };
        hash
    } else {
        input
            .query
            .filter(|q| !q.trim().is_empty())
            .unwrap_or(title)
    };
    match s
        .eh
        .lookup(
            &site,
            cookie.as_deref(),
            mode,
            &query,
            input.include_expunged.unwrap_or(false),
            settings_snapshot.send_cookies_to_e_hentai,
        )
        .await
    {
        Ok(candidates) => {
            Json(json!({"mode":mode,"query":query,"candidates":candidates})).into_response()
        }
        Err((status, message)) => err(
            StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_GATEWAY),
            message,
        ),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct EhBindInput {
    url: Option<String>,
    gid: Option<String>,
    token: Option<String>,
    domain: Option<String>,
}

pub(super) async fn eh_bind_book(
    State(s): State<Arc<AppState>>,
    Path(book_id): Path<String>,
    Json(input): Json<EhBindInput>,
) -> Response {
    let version_id = match representative_version_id(&s, &book_id) {
        Ok(version_id) => version_id,
        Err(response) => return response,
    };
    eh_bind(State(s), Path(version_id), Json(input)).await
}

pub(super) async fn eh_bind(
    State(s): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(input): Json<EhBindInput>,
) -> Response {
    let gallery = if let Some(url) = input.url.as_deref() {
        match eh_client::parse_gallery_url(url) {
            Ok(g) => g,
            Err(e) => return err(StatusCode::BAD_REQUEST, e),
        }
    } else {
        let (Some(gid), Some(token)) = (input.gid, input.token) else {
            return err(
                StatusCode::BAD_REQUEST,
                "Provide a gallery URL or gid and token",
            );
        };
        let Some(gid) = eh_client::normalize_gid(&gid) else {
            return err(StatusCode::BAD_REQUEST, "Invalid E-Hentai gallery identity");
        };
        if token.is_empty()
            || !token.bytes().all(|b| b.is_ascii_hexdigit())
            || !matches!(
                input.domain.as_deref().unwrap_or("e-hentai.org"),
                "e-hentai.org" | "exhentai.org"
            )
        {
            return err(StatusCode::BAD_REQUEST, "Invalid E-Hentai gallery identity");
        }
        GalleryRef {
            gid,
            token: token.to_ascii_lowercase(),
            domain: input.domain.unwrap_or_else(|| "e-hentai.org".into()),
        }
    };
    {
        let mut conn = match s.db.lock() {
            Ok(c) => c,
            Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"),
        };
        let tx = match conn.transaction() {
            Ok(tx) => tx,
            Err(e) => return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
        };
        let current = tx.query_row(
            "SELECT eh_gid,eh_token,eh_domain FROM versions WHERE id=?1",
            [&id],
            |r| {
                Ok((
                    r.get::<_, Option<String>>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, Option<String>>(2)?,
                ))
            },
        );
        let (gid, token, domain) = match current {
            Ok(v) => v,
            Err(rusqlite::Error::QueryReturnedNoRows) => {
                return err(StatusCode::NOT_FOUND, "entry not found");
            }
            Err(e) => return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
        };
        if (gid.as_deref(), token.as_deref(), domain.as_deref())
            != (
                Some(&gallery.gid),
                Some(&gallery.token),
                Some(&gallery.domain),
            )
        {
            if let Err(e) = tx.execute("UPDATE versions SET eh_gid=?2,eh_token=?3,eh_domain=?4,eh_title=NULL,eh_title_jpn=NULL,eh_refreshed_at=NULL,eh_error=NULL,eh_bind_source='manual',updated_at=?5 WHERE id=?1", params![id,gallery.gid,gallery.token,gallery.domain,now()]) { return err(StatusCode::INTERNAL_SERVER_ERROR,e.to_string()); }
            if let Err(e) = tx.execute("DELETE FROM version_tags WHERE version_id=?1", [&id]) {
                return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
            }
        }
        if let Err(e) = tx.execute(
            "UPDATE versions SET eh_bind_source='manual',updated_at=?2 WHERE id=?1",
            params![id, now()],
        ) {
            return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
        }
        if let Err(e) = tx.commit() {
            return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
        }
    }
    let eh_options = s
        .eh_settings
        .lock()
        .map(|settings| settings.clone())
        .unwrap_or_else(|_| crate::app::EhSettings::default());
    let result =
        s.eh.gdata_with_options(std::slice::from_ref(&gallery), eh_options.additional_tags)
            .await
            .into_iter()
            .next()
            .unwrap_or_else(|| Err("No metadata returned".into()));
    save_eh_result(&s, &id, &gallery, result, false)
}

pub(super) async fn eh_unbind(State(s): State<Arc<AppState>>, Path(id): Path<String>) -> Response {
    let mut conn = match s.db.lock() {
        Ok(conn) => conn,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"),
    };
    let tx = match conn.transaction() {
        Ok(tx) => tx,
        Err(error) => return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
    };
    let exists = match tx.query_row("SELECT 1 FROM versions WHERE id=?1", [&id], |_| Ok(())) {
        Ok(()) => true,
        Err(rusqlite::Error::QueryReturnedNoRows) => false,
        Err(error) => return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
    };
    if !exists {
        return err(StatusCode::NOT_FOUND, "entry not found");
    }
    if let Err(error) = tx.execute(
        "UPDATE versions SET eh_gid=NULL,eh_token=NULL,eh_domain=NULL,eh_bind_source=NULL,eh_title=NULL,eh_title_jpn=NULL,eh_refreshed_at=NULL,eh_error=NULL,updated_at=?2 WHERE id=?1",
        params![id, now()],
    ) {
        return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string());
    }
    if let Err(error) = tx.execute("DELETE FROM version_tags WHERE version_id=?1", [&id]) {
        return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string());
    }
    match tx.commit() {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(error) => err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
    }
}

pub(super) async fn eh_refresh_book(
    State(s): State<Arc<AppState>>,
    Path(book_id): Path<String>,
) -> Response {
    let version_id = match representative_version_id(&s, &book_id) {
        Ok(version_id) => version_id,
        Err(response) => return response,
    };
    eh_refresh(State(s), Path(version_id)).await
}

pub(super) async fn eh_refresh(State(s): State<Arc<AppState>>, Path(id): Path<String>) -> Response {
    let gallery = match bound_gallery(&s, &id) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let eh_options = s
        .eh_settings
        .lock()
        .map(|settings| settings.clone())
        .unwrap_or_else(|_| crate::app::EhSettings::default());
    let result =
        s.eh.gdata_with_options(std::slice::from_ref(&gallery), eh_options.additional_tags)
            .await
            .into_iter()
            .next()
            .unwrap_or_else(|| Err("No metadata returned".into()));
    save_eh_result(&s, &id, &gallery, result, true)
}

pub(super) async fn refresh_bound_version(
    s: &AppState,
    id: &str,
    gallery: &GalleryRef,
    additional_tags: bool,
) -> Result<Result<(), String>, String> {
    let result =
        s.eh.gdata_with_options(std::slice::from_ref(gallery), additional_tags)
            .await
            .into_iter()
            .next()
            .unwrap_or_else(|| Err("No metadata returned".into()));
    save_eh_result_data(s, id, gallery, result, true).map(|result| result.map_or(Ok(()), Err))
}

pub(super) fn selected_refresh_versions(
    s: &AppState,
    entry_ids: &[String],
) -> Result<Vec<(String, String, GalleryRef)>, String> {
    let conn =
        s.db.lock()
            .map_err(|_| "database unavailable".to_string())?;
    let mut stmt = conn
        .prepare("SELECT v.id,v.book_id,v.eh_gid,v.eh_token,v.eh_domain FROM versions v WHERE v.eh_gid IS NOT NULL AND v.status='active' ORDER BY v.id")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())?;
    let ids = entry_ids.iter().collect::<std::collections::HashSet<_>>();
    Ok(rows
        .into_iter()
        .filter(|(version_id, book_id, ..)| ids.contains(version_id) || ids.contains(book_id))
        .map(|(version_id, book_id, gid, token, domain)| {
            (version_id, book_id, GalleryRef { gid, token, domain })
        })
        .collect())
}

pub(super) fn is_explicit_block(message: &str) -> bool {
    let message = message.to_ascii_lowercase();
    [
        "temporarily banned",
        "rate limiting",
        "rate limit",
        "access denied",
        "login wall",
        "non-html response",
        "http 401",
        "http 403",
        "http 429",
        "credentials are not configured",
    ]
    .iter()
    .any(|marker| message.contains(marker))
}

enum CoverHashLookup {
    Current(String),
    Unavailable,
    Invalid,
}

fn cached_lookup_cover_sha1(
    root_path: &str,
    relative_path: &str,
    data_dir: &std::path::Path,
    other_roots: &[std::path::PathBuf],
    hash_version: i64,
    cached_size: Option<u64>,
    cached_mtime: Option<i64>,
    cached_hash: Option<String>,
) -> CoverHashLookup {
    let canonical_root = match crate::roots::validate_snapshot(root_path, data_dir, other_roots) {
        Ok(root) => root,
        Err(error)
            if matches!(
                error.as_str(),
                "root directory is unavailable" | "root must be a readable directory"
            ) =>
        {
            return CoverHashLookup::Unavailable;
        }
        Err(_) => return CoverHashLookup::Invalid,
    };
    if canonical_root != std::path::PathBuf::from(root_path) {
        return CoverHashLookup::Invalid;
    }
    let archive_path = match std::fs::canonicalize(canonical_root.join(relative_path)) {
        Ok(path) => path,
        Err(_) => return CoverHashLookup::Unavailable,
    };
    if crate::scanner::relative_path(&canonical_root, &archive_path).is_err() {
        return CoverHashLookup::Invalid;
    }
    let metadata = match std::fs::metadata(&archive_path) {
        Ok(metadata) => metadata,
        Err(_) => return CoverHashLookup::Unavailable,
    };
    let current_mtime = match metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|duration| duration.as_secs() as i64)
    {
        Some(mtime) => mtime,
        None => return CoverHashLookup::Unavailable,
    };
    if hash_version == 1
        && cached_size == Some(metadata.len())
        && cached_mtime == Some(current_mtime)
    {
        if let Some(hash) = cached_hash {
            return CoverHashLookup::Current(hash);
        }
    }
    match crate::cover::raw_first_sha1(&archive_path) {
        Ok(hash) => CoverHashLookup::Current(hash),
        Err(_) => CoverHashLookup::Invalid,
    }
}

fn bound_gallery(s: &AppState, id: &str) -> Result<GalleryRef, Response> {
    let conn =
        s.db.lock()
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"))?;
    let binding = conn
        .query_row(
            "SELECT eh_gid,eh_token,eh_domain FROM versions WHERE id=?1",
            [id],
            |r| {
                Ok((
                    r.get::<_, Option<String>>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, Option<String>>(2)?,
                ))
            },
        )
        .optional()
        .map_err(|e| err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let Some((Some(gid), Some(token), Some(domain))) = binding else {
        return Err(if binding.is_none() {
            err(StatusCode::NOT_FOUND, "entry not found")
        } else {
            err(StatusCode::BAD_REQUEST, "entry is not bound to E-Hentai")
        });
    };
    Ok(GalleryRef { gid, token, domain })
}

fn save_eh_result(
    s: &AppState,
    id: &str,
    gallery: &GalleryRef,
    result: Result<eh_client::Metadata, String>,
    preserve_on_error: bool,
) -> Response {
    match save_eh_result_data(s, id, gallery, result, preserve_on_error) {
        Ok(_) => get_entry_response(s, id),
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

pub(super) fn save_eh_result_data(
    s: &AppState,
    id: &str,
    gallery: &GalleryRef,
    result: Result<eh_client::Metadata, String>,
    preserve_on_error: bool,
) -> Result<Option<String>, String> {
    let mut conn =
        s.db.lock()
            .map_err(|_| "database unavailable".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    match result {
        Ok(metadata) => {
            let changed=tx.execute("UPDATE versions SET eh_title=?5,eh_title_jpn=?6,eh_refreshed_at=?7,eh_error=NULL,updated_at=?7 WHERE id=?1 AND eh_gid=?2 AND eh_token=?3 AND eh_domain=?4",params![id,gallery.gid,gallery.token,gallery.domain,metadata.title,metadata.title_jpn,now()]).map_err(|e|e.to_string())?;
            if changed > 0 {
                tx.execute("DELETE FROM version_tags WHERE version_id=?1", [id])
                    .map_err(|e| e.to_string())?;
                for tag in metadata.tags {
                    tx.execute(
                        "INSERT OR IGNORE INTO version_tags(version_id,tag) VALUES(?1,?2)",
                        params![id, crate::db::normalize_text(&tag)],
                    )
                    .map_err(|e| e.to_string())?;
                }
            }
            tx.commit().map_err(|e| e.to_string())?;
            Ok(None)
        }
        Err(message) => {
            if preserve_on_error {
                tx.execute("UPDATE versions SET eh_error=?5,updated_at=?6 WHERE id=?1 AND eh_gid=?2 AND eh_token=?3 AND eh_domain=?4",params![id,gallery.gid,gallery.token,gallery.domain,message,now()]).map_err(|e|e.to_string())?;
            } else {
                tx.execute("UPDATE versions SET eh_error=?5,updated_at=?6 WHERE id=?1 AND eh_gid=?2 AND eh_token=?3 AND eh_domain=?4",params![id,gallery.gid,gallery.token,gallery.domain,message,now()]).map_err(|e|e.to_string())?;
            }
            tx.commit().map_err(|e| e.to_string())?;
            Ok(Some(message))
        }
    }
}
