use super::{err, now};
use crate::app::AppState;
use axum::{
    Json,
    extract::{Path, RawQuery, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use rusqlite::{OptionalExtension, params, params_from_iter, types::Value as SqlValue};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::HashMap, sync::Arc};
use unicode_normalization::UnicodeNormalization;
const ENTRY_COLUMNS: &str = concat!(
    "id,root_id,relative_path,status,title,custom_title,note,",
    "page_count,file_size,file_mtime,cover_key,cover_sha1,eh_gid,eh_token,",
    "eh_domain,eh_title,eh_title_jpn,eh_refreshed_at,eh_error,",
    "open_count,last_opened_at,created_at,updated_at,eh_bind_source,index_error",
);
pub(super) const REPRESENTATIVE_VERSION_QUERY: &str = "SELECT id FROM versions WHERE book_id=?1 ORDER BY (status='active') DESC,created_at,id LIMIT 1";

fn tag_filter_clause(tag: usize, exclude: bool) -> String {
    let matching_books = format!(
        "(SELECT v.book_id FROM version_tags t INDEXED BY idx_version_tags_tag JOIN versions v ON v.id=t.version_id WHERE t.tag=?{tag} UNION ALL SELECT t.book_id FROM book_tags t INDEXED BY idx_book_tags_tag WHERE t.tag=?{tag} AND t.origin='local')"
    );
    let hidden_books = format!(
        "(SELECT h.book_id FROM book_tags h INDEXED BY idx_book_tags_tag WHERE h.tag=?{tag} AND h.origin='hidden')"
    );
    if exclude {
        format!("(entries.id NOT IN {matching_books} OR entries.id IN {hidden_books})")
    } else {
        format!("(entries.id IN {matching_books} AND entries.id NOT IN {hidden_books})")
    }
}

fn normalize_tag(value: &str) -> Result<String, String> {
    let normalized = value.trim().nfkc().collect::<String>().to_lowercase();
    let normalized = if let Some((namespace, tag)) = normalized.split_once(':') {
        let (namespace, tag) = (namespace.trim(), tag.trim());
        if namespace.is_empty() || tag.is_empty() || tag.contains(':') {
            return Err(format!("invalid tag: {value}"));
        }
        format!("{namespace}:{tag}")
    } else {
        normalized.trim().to_owned()
    };
    if normalized.is_empty() {
        Err("tag cannot be empty".into())
    } else {
        Ok(normalized)
    }
}

fn query_params(raw: Option<&str>) -> Vec<(String, String)> {
    form_urlencoded::parse(raw.unwrap_or_default().as_bytes())
        .into_owned()
        .collect()
}

pub(super) async fn list_entries(
    State(s): State<Arc<AppState>>,
    RawQuery(raw): RawQuery,
) -> Response {
    let pairs = query_params(raw.as_deref());
    let one = |name: &str| {
        pairs
            .iter()
            .rev()
            .find(|(key, _)| key == name)
            .map(|(_, v)| v.clone())
    };
    let status = one("status").unwrap_or_else(|| "active".into());
    if status != "active" && status != "missing" {
        return err(StatusCode::BAD_REQUEST, "invalid status");
    }
    let sort = one("sort").unwrap_or_else(|| "added".into());
    let requested_order = one("order");
    if requested_order
        .as_deref()
        .is_some_and(|order| !matches!(order, "asc" | "desc"))
    {
        return err(StatusCode::BAD_REQUEST, "order must be asc or desc");
    }
    let order_direction = requested_order.as_deref().unwrap_or(match sort.as_str() {
        "added" | "openCount" | "lastOpened" => "desc",
        "title" => "asc",
        _ => "desc",
    });
    let order = match sort.as_str() {
        "added" => match order_direction {
            "asc" => "created_at ASC,id ASC".to_owned(),
            _ => "created_at DESC,id ASC".to_owned(),
        },
        "title" => {
            let title = if s
                .eh_settings
                .lock()
                .map(|settings| settings.prefer_original_title)
                .unwrap_or(false)
            {
                "COALESCE(NULLIF(custom_title,''),NULLIF(eh_title_jpn,''),NULLIF(eh_title,''),title)"
            } else {
                "COALESCE(NULLIF(custom_title,''),NULLIF(eh_title,''),NULLIF(eh_title_jpn,''),title)"
            };
            let direction = if order_direction == "desc" {
                "DESC"
            } else {
                "ASC"
            };
            format!("norm_text({title}) {direction},id ASC")
        }
        "openCount" => match order_direction {
            "asc" => "open_count ASC,id ASC".to_owned(),
            _ => "open_count DESC,id ASC".to_owned(),
        },
        "lastOpened" => match order_direction {
            "asc" => {
                "CASE WHEN last_opened_at IS NULL THEN 1 ELSE 0 END ASC,last_opened_at ASC,id ASC"
                    .to_owned()
            }
            _ => {
                "CASE WHEN last_opened_at IS NULL THEN 1 ELSE 0 END ASC,last_opened_at DESC,id ASC"
                    .to_owned()
            }
        },
        _ => return err(StatusCode::BAD_REQUEST, "invalid sort"),
    };
    let limit = one("limit")
        .and_then(|v| v.parse::<u32>().ok())
        .unwrap_or(100)
        .clamp(1, 500);
    let offset = one("offset")
        .and_then(|v| v.parse::<u32>().ok())
        .unwrap_or(0);
    let q = one("q")
        .unwrap_or_default()
        .trim()
        .nfkc()
        .collect::<String>()
        .to_lowercase();
    let root = one("rootId").filter(|v| !v.is_empty());
    let bind_source = one("ehBindSource");
    if bind_source
        .as_deref()
        .is_some_and(|source| !matches!(source, "auto" | "manual"))
    {
        return err(
            StatusCode::BAD_REQUEST,
            "ehBindSource must be auto or manual",
        );
    }
    let mut include = Vec::new();
    let mut exclude = Vec::new();
    for (key, value) in pairs
        .iter()
        .filter(|(k, _)| k == "includeTags" || k == "excludeTags")
    {
        let tag = match normalize_tag(value) {
            Ok(tag) => tag,
            Err(e) => return err(StatusCode::BAD_REQUEST, e),
        };
        let list = if key == "includeTags" {
            &mut include
        } else {
            &mut exclude
        };
        if !list.contains(&tag) {
            list.push(tag);
        }
    }
    let mut clauses = vec!["status=?".to_owned()];
    let mut values = vec![SqlValue::Text(status)];
    for (parameter, column) in [("unbound", "eh_gid"), ("hasIndexError", "index_error")] {
        if let Some(value) = one(parameter) {
            let enabled = match value.as_str() {
                "true" => true,
                "false" => false,
                _ => {
                    return err(
                        StatusCode::BAD_REQUEST,
                        format!("{parameter} must be true or false"),
                    );
                }
            };
            if parameter == "unbound" {
                clauses.push(format!(
                    "entries.{column} IS {}NULL",
                    if enabled { "" } else { "NOT " }
                ));
            } else if enabled {
                clauses.push("EXISTS(SELECT 1 FROM versions bad_version WHERE bad_version.book_id=entries.id AND bad_version.index_error IS NOT NULL)".to_owned());
            } else {
                clauses.push("NOT EXISTS(SELECT 1 FROM versions bad_version WHERE bad_version.book_id=entries.id AND bad_version.index_error IS NOT NULL)".to_owned());
            }
        }
    }
    if let Some(root) = root {
        values.push(SqlValue::Text(root));
        clauses.push(format!("EXISTS(SELECT 1 FROM versions filtered WHERE filtered.book_id=entries.id AND filtered.root_id=?{})", values.len()));
    }
    if let Some(source) = bind_source {
        values.push(SqlValue::Text(source));
        clauses.push(format!("entries.eh_bind_source=?{}", values.len()));
    }
    if !q.is_empty() {
        values.push(SqlValue::Text(q));
        let n = values.len();
        clauses.push(format!("(instr(norm_text(COALESCE(NULLIF(custom_title,''),NULLIF(eh_title_jpn,''),NULLIF(eh_title,''),title)),?{n})>0 OR EXISTS(SELECT 1 FROM versions found WHERE found.book_id=entries.id AND (instr(norm_text(found.title),?{n})>0 OR instr(norm_text(COALESCE(found.eh_title,'')),?{n})>0 OR instr(norm_text(COALESCE(found.eh_title_jpn,'')),?{n})>0 OR instr(norm_text(path_basename(found.relative_path)),?{n})>0)))"));
    }
    for tag in include {
        values.push(SqlValue::Text(tag));
        clauses.push(tag_filter_clause(values.len(), false));
    }
    for tag in exclude {
        values.push(SqlValue::Text(tag));
        clauses.push(tag_filter_clause(values.len(), true));
    }
    let where_sql = clauses.join(" AND ");
    let conn = match s.db.lock() {
        Ok(c) => c,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"),
    };
    let total: i64 = match conn.query_row(
        &format!("SELECT count(*) FROM entries WHERE {where_sql}"),
        params_from_iter(values.iter()),
        |r| r.get(0),
    ) {
        Ok(v) => v,
        Err(e) => return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    };
    let mut page_values = values.clone();
    page_values.push(SqlValue::Integer(limit as i64));
    page_values.push(SqlValue::Integer(offset as i64));
    let sql = format!(
        "SELECT {ENTRY_COLUMNS} FROM entries WHERE {where_sql} ORDER BY {order} LIMIT ?{} OFFSET ?{}",
        page_values.len() - 1,
        page_values.len()
    );
    let mut st = match conn.prepare(&sql) {
        Ok(v) => v,
        Err(e) => return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    };
    let rows = st.query_map(params_from_iter(page_values.iter()), entry_from_row);
    let mut entries = match rows.and_then(|r| r.collect::<rusqlite::Result<Vec<_>>>()) {
        Ok(v) => v,
        Err(e) => return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    };
    if let Err(e) = attach_tags_batch(&conn, &mut entries) {
        return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
    }
    for entry in &mut entries {
        apply_eh_title_preference(&s, entry);
    }
    Json(json!({"entries":entries,"total":total,"limit":limit,"offset":offset})).into_response()
}

pub(super) async fn list_tags(State(s): State<Arc<AppState>>, RawQuery(raw): RawQuery) -> Response {
    let params = query_params(raw.as_deref());
    let q = params
        .iter()
        .rev()
        .find(|(key, _)| key == "q")
        .map(|(_, value)| value.trim().nfkc().collect::<String>().to_lowercase())
        .unwrap_or_default();
    let limit = params
        .iter()
        .rev()
        .find(|(key, _)| key == "limit")
        .and_then(|(_, value)| value.parse::<usize>().ok())
        .map(|limit| limit.clamp(1, 200));
    let conn = match s.db.lock() {
        Ok(c) => c,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"),
    };
    match conn.prepare("SELECT DISTINCT t.tag FROM entry_tags t WHERE t.origin IN ('eh','local') AND NOT EXISTS(SELECT 1 FROM entry_tags h WHERE h.entry_id=t.entry_id AND h.tag=t.tag AND h.origin='hidden') AND instr(t.tag,?1)>0 ORDER BY t.tag ASC LIMIT ?2").and_then(|mut st|st.query_map(rusqlite::params![q, limit.map(|limit| limit as i64).unwrap_or(-1)],|r|r.get::<_,String>(0)).and_then(|r|r.collect::<rusqlite::Result<Vec<_>>>())) {
        Ok(tags)=>Json(json!({"tags":tags})).into_response(),Err(e)=>err(StatusCode::INTERNAL_SERVER_ERROR,e.to_string())
    }
}

pub(super) async fn get_entry(State(s): State<Arc<AppState>>, Path(id): Path<String>) -> Response {
    get_entry_detail_response(&s, &id)
}

fn get_entry_detail_response(s: &AppState, id: &str) -> Response {
    let conn = match s.db.lock() {
        Ok(c) => c,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"),
    };
    match conn.query_row(
        &format!("SELECT {ENTRY_COLUMNS} FROM entries WHERE id=?1"),
        [&id],
        entry_from_row,
    ) {
        Ok(mut entry) => {
            if let Err(error) = attach_tags(&conn, &mut entry) {
                return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string());
            }
            apply_eh_title_preference(s, &mut entry);
            let mut statement = match conn.prepare(
                "SELECT v.id,b.id,v.root_id,v.relative_path,v.status,v.title,b.custom_title,b.note,v.page_count,v.file_size,v.file_mtime,v.cover_key,v.cover_sha1,v.eh_gid,v.eh_token,v.eh_domain,v.eh_title,v.eh_title_jpn,v.eh_refreshed_at,v.eh_error,b.open_count,b.last_opened_at,b.created_at,MAX(b.updated_at,v.updated_at),v.eh_bind_source,v.index_error FROM versions v JOIN books b ON b.id=v.book_id WHERE b.id=?1 ORDER BY v.created_at,v.id",
            ) {
                Ok(statement) => statement,
                Err(error) => return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
            };
            let rows = match statement.query_map([&id], entry_from_version_row) {
                Ok(rows) => match rows.collect::<rusqlite::Result<Vec<_>>>() {
                    Ok(rows) => rows,
                    Err(error) => return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
                },
                Err(error) => return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
            };
            let mut versions = Vec::new();
            for (version_id, mut version) in rows {
                if let Err(error) = attach_version_tags(&conn, &mut version, &version_id) {
                    return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string());
                }
                apply_eh_title_preference(s, &mut version);
                versions.push(EntryWithVersionId {
                    entry: version,
                    version_id,
                });
            }
            Json(EntryDetailResponse { entry, versions }).into_response()
        }
        Err(rusqlite::Error::QueryReturnedNoRows) => err(StatusCode::NOT_FOUND, "entry not found"),
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

#[derive(Serialize)]
struct EntryDetailResponse {
    #[serde(flatten)]
    entry: Entry,
    versions: Vec<EntryWithVersionId>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EntryWithVersionId {
    #[serde(flatten)]
    entry: Entry,
    version_id: String,
}

fn attach_tags(conn: &rusqlite::Connection, entry: &mut Entry) -> rusqlite::Result<()> {
    let version_id = conn.query_row(REPRESENTATIVE_VERSION_QUERY, [&entry.id], |row| {
        row.get::<_, String>(0)
    })?;
    let mut st = conn.prepare(
        "SELECT tag,'eh' AS origin FROM version_tags WHERE version_id=?1 UNION ALL SELECT tag,origin FROM book_tags WHERE book_id=?2 ORDER BY tag ASC",
    )?;
    for row in st.query_map(params![version_id, entry.id], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
    })? {
        let (tag, origin) = row?;
        match origin.as_str() {
            "eh" => entry.eh_tags.push(tag),
            "local" => entry.local_tags.push(tag),
            "hidden" => entry.hidden_tags.push(tag),
            _ => {}
        }
    }
    entry.tags = entry
        .eh_tags
        .iter()
        .chain(entry.local_tags.iter())
        .filter(|tag| !entry.hidden_tags.iter().any(|hidden| hidden == *tag))
        .cloned()
        .collect();
    entry.tags.sort();
    entry.tags.dedup();
    Ok(())
}

fn attach_tags_batch(conn: &rusqlite::Connection, entries: &mut [Entry]) -> rusqlite::Result<()> {
    if entries.is_empty() {
        return Ok(());
    }
    let placeholders = std::iter::repeat_n("?", entries.len())
        .collect::<Vec<_>>()
        .join(",");
    let entry_ids = entries
        .iter()
        .map(|entry| entry.id.clone())
        .collect::<Vec<_>>();
    let representative_sql = format!(
        "SELECT b.id,(SELECT rv.id FROM versions rv WHERE rv.book_id=b.id ORDER BY (rv.status='active') DESC,rv.created_at,rv.id LIMIT 1) \
         FROM books b WHERE b.id IN ({placeholders})"
    );
    let selected_versions = conn
        .prepare(&representative_sql)?
        .query_map(params_from_iter(entry_ids.iter()), |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?
        .collect::<rusqlite::Result<HashMap<_, _>>>()?;
    if selected_versions.len() != entries.len() {
        return Err(rusqlite::Error::QueryReturnedNoRows);
    }
    let version_ids = entries
        .iter()
        .map(|entry| selected_versions[&entry.id].clone())
        .collect::<Vec<_>>();
    let mut tag_values = version_ids
        .iter()
        .cloned()
        .map(SqlValue::Text)
        .collect::<Vec<_>>();
    tag_values.extend(entry_ids.iter().cloned().map(SqlValue::Text));
    let tag_placeholders = std::iter::repeat_n("?", entries.len())
        .collect::<Vec<_>>()
        .join(",");
    let tags_sql = format!(
        "SELECT version_id,tag,'eh' AS origin FROM version_tags WHERE version_id IN ({tag_placeholders}) \
         UNION ALL SELECT book_id,tag,origin FROM book_tags WHERE book_id IN ({placeholders}) ORDER BY tag ASC"
    );
    let entry_by_version = entries
        .iter()
        .enumerate()
        .map(|(index, entry)| (selected_versions[&entry.id].clone(), index))
        .collect::<HashMap<_, _>>();
    let entry_indices = entries
        .iter()
        .enumerate()
        .map(|(index, entry)| (entry.id.clone(), index))
        .collect::<HashMap<_, _>>();
    let mut statement = conn.prepare(&tags_sql)?;
    let rows = statement.query_map(params_from_iter(tag_values.iter()), |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
        ))
    })?;
    for row in rows {
        let (source_id, tag, origin) = row?;
        let entry_index = if origin == "eh" {
            entry_by_version.get(&source_id).copied()
        } else {
            entry_indices.get(&source_id).copied()
        };
        let Some(entry) = entry_index.and_then(|index| entries.get_mut(index)) else {
            continue;
        };
        match origin.as_str() {
            "eh" => entry.eh_tags.push(tag),
            "local" => entry.local_tags.push(tag),
            "hidden" => entry.hidden_tags.push(tag),
            _ => {}
        }
    }
    for entry in entries {
        entry.tags = entry
            .eh_tags
            .iter()
            .chain(entry.local_tags.iter())
            .filter(|tag| !entry.hidden_tags.iter().any(|hidden| hidden == *tag))
            .cloned()
            .collect();
        entry.tags.sort();
        entry.tags.dedup();
    }
    Ok(())
}

fn attach_version_tags(
    conn: &rusqlite::Connection,
    entry: &mut Entry,
    version_id: &str,
) -> rusqlite::Result<()> {
    entry.eh_tags = conn
        .prepare("SELECT tag FROM version_tags WHERE version_id=?1 ORDER BY tag")?
        .query_map([version_id], |row| row.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    entry.local_tags.clear();
    entry.hidden_tags.clear();
    let mut statement = conn.prepare("SELECT tag,origin FROM book_tags WHERE book_id=?1")?;
    for row in statement.query_map([&entry.id], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })? {
        let (tag, origin) = row?;
        match origin.as_str() {
            "local" => entry.local_tags.push(tag),
            "hidden" => entry.hidden_tags.push(tag),
            _ => {}
        }
    }
    entry.tags = entry
        .eh_tags
        .iter()
        .chain(entry.local_tags.iter())
        .filter(|tag| !entry.hidden_tags.iter().any(|hidden| hidden == *tag))
        .cloned()
        .collect();
    entry.tags.sort();
    entry.tags.dedup();
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct AttachVersionInput {
    version_id: String,
}

pub(super) async fn attach_version(
    State(s): State<Arc<AppState>>,
    Path(book_id): Path<String>,
    Json(input): Json<AttachVersionInput>,
) -> Response {
    let mut conn = match s.db.lock() {
        Ok(conn) => conn,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"),
    };
    let tx = match conn.transaction() {
        Ok(tx) => tx,
        Err(error) => return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
    };
    let source = tx.query_row(
        "SELECT book_id FROM versions WHERE id=?1",
        [&input.version_id],
        |row| row.get::<_, String>(0),
    );
    let source_id = match source {
        Ok(source_id) => source_id,
        Err(rusqlite::Error::QueryReturnedNoRows) => {
            return err(StatusCode::NOT_FOUND, "version not found");
        }
        Err(error) => return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
    };
    if source_id == book_id {
        return err(
            StatusCode::CONFLICT,
            "version is already attached to this book",
        );
    }
    let target_exists = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM books WHERE id=?1)",
        [&book_id],
        |row| row.get::<_, bool>(0),
    );
    if !matches!(target_exists, Ok(true)) {
        return err(StatusCode::NOT_FOUND, "target book not found");
    }
    let source_state = tx.query_row(
        "SELECT custom_title,note,open_count,last_opened_at FROM books WHERE id=?1",
        [&source_id],
        |row| {
            Ok((
                row.get::<_, Option<String>>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, Option<i64>>(3)?,
            ))
        },
    );
    let (custom_title, note, source_open_count, source_last_opened) = match source_state {
        Ok(state) => state,
        Err(error) => return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
    };
    let has_personal_tags = match tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM book_tags WHERE book_id=?1)",
        [&source_id],
        |row| row.get::<_, bool>(0),
    ) {
        Ok(value) => value,
        Err(error) => return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
    };
    let source_version_count = match tx.query_row(
        "SELECT count(*) FROM versions WHERE book_id=?1",
        [&source_id],
        |row| row.get::<_, i64>(0),
    ) {
        Ok(value) => value,
        Err(error) => return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
    };
    if custom_title.is_some() || !note.is_empty() || has_personal_tags || source_version_count != 1
    {
        return err(
            StatusCode::CONFLICT,
            "source book has personal edits or multiple versions",
        );
    }
    if let Err(error) = tx.execute(
        "UPDATE versions SET book_id=?1 WHERE id=?2 AND book_id=?3",
        params![book_id, input.version_id, source_id],
    ) {
        return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string());
    }
    if let Err(error) = tx.execute(
        "UPDATE open_events SET book_id=?1 WHERE version_id=?2 AND book_id=?3",
        params![book_id, input.version_id, source_id],
    ) {
        return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string());
    }
    if let Err(error) = tx.execute(
        "UPDATE books SET open_count=open_count+?1,last_opened_at=CASE WHEN ?2 IS NOT NULL AND (last_opened_at IS NULL OR last_opened_at<?2) THEN ?2 ELSE last_opened_at END,updated_at=?3 WHERE id=?4",
        params![source_open_count, source_last_opened, now(), book_id],
    ) {
        return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string());
    }
    if let Err(error) = tx.execute("DELETE FROM books WHERE id=?1", [&source_id]) {
        return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string());
    }
    if let Err(error) = tx.commit() {
        return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string());
    }
    drop(conn);
    get_entry_detail_response(&s, &book_id)
}

fn entry_from_version_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<(String, Entry)> {
    let version_id = row.get(0)?;
    Ok((
        version_id,
        Entry {
            id: row.get(1)?,
            root_id: row.get(2)?,
            relative_path: row.get(3)?,
            status: row.get(4)?,
            title: row.get(5)?,
            custom_title: row.get(6)?,
            note: row.get(7)?,
            page_count: row.get(8)?,
            file_size: row.get(9)?,
            file_mtime: row.get(10)?,
            cover_key: row.get(11)?,
            cover_sha1: row.get(12)?,
            eh_gid: row.get(13)?,
            eh_token: row.get(14)?,
            eh_domain: row.get(15)?,
            eh_title: row.get(16)?,
            eh_title_jpn: row.get(17)?,
            eh_display_title: None,
            eh_bind_source: row.get(24)?,
            eh_refreshed_at: row.get(18)?,
            eh_error: row.get(19)?,
            open_count: row.get(20)?,
            last_opened_at: row.get(21)?,
            created_at: row.get(22)?,
            updated_at: row.get(23)?,
            index_error: row.get(25)?,
            effective_title: String::new(),
            tags: Vec::new(),
            eh_tags: Vec::new(),
            local_tags: Vec::new(),
            hidden_tags: Vec::new(),
        },
    ))
}

pub(super) fn apply_eh_title_preference(state: &AppState, entry: &mut Entry) {
    let prefer_original = state
        .eh_settings
        .lock()
        .map(|settings| settings.prefer_original_title)
        .unwrap_or(false);
    entry.eh_display_title = if prefer_original {
        entry
            .eh_title_jpn
            .as_ref()
            .filter(|title| !title.is_empty())
            .or(entry.eh_title.as_ref().filter(|title| !title.is_empty()))
    } else {
        entry
            .eh_title
            .as_ref()
            .filter(|title| !title.is_empty())
            .or(entry
                .eh_title_jpn
                .as_ref()
                .filter(|title| !title.is_empty()))
    }
    .cloned();
    entry.effective_title = entry
        .custom_title
        .as_deref()
        .filter(|title| !title.is_empty())
        .or(entry.eh_display_title.as_deref())
        .unwrap_or(&entry.title)
        .to_owned();
}

pub(super) async fn patch_entry(
    State(s): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Response {
    let patch = match EntryPatch::parse(&body) {
        Ok(patch) => patch,
        Err(error) => return err(StatusCode::BAD_REQUEST, error),
    };
    if patch.is_empty() {
        return err(StatusCode::BAD_REQUEST, "no fields to update");
    }
    let mut conn = match s.db.lock() {
        Ok(c) => c,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"),
    };
    let tx = match conn.transaction() {
        Ok(v) => v,
        Err(e) => return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    };
    if !matches!(
        tx.query_row("SELECT 1 FROM entries WHERE id=?1", [&id], |r| r
            .get::<_, i32>(0))
            .optional(),
        Ok(Some(_))
    ) {
        return err(StatusCode::NOT_FOUND, "entry not found");
    }
    if let Some(custom_title) = patch.custom_title {
        if let Err(e) = tx.execute(
            "UPDATE books SET custom_title=?1 WHERE id=?2",
            params![custom_title, id],
        ) {
            return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
        }
    }
    if let Some(note) = patch.note {
        if let Err(e) = tx.execute("UPDATE books SET note=?1 WHERE id=?2", params![note, id]) {
            return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
        }
    }
    for (origin, tags) in [("local", patch.local_tags), ("hidden", patch.hidden_tags)] {
        if let Some(tags) = tags {
            if let Err(e) = tx.execute(
                "DELETE FROM book_tags WHERE book_id=?1 AND origin=?2",
                params![id, origin],
            ) {
                return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
            }
            for tag in tags {
                if let Err(e) = tx.execute(
                    "INSERT INTO book_tags(book_id,tag,origin) VALUES(?1,?2,?3)",
                    params![id, tag, origin],
                ) {
                    return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
                }
            }
        }
    }
    if let Err(e) = tx.execute(
        "UPDATE books SET updated_at=?1 WHERE id=?2",
        params![now(), id],
    ) {
        return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
    }
    if let Err(e) = tx.commit() {
        return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
    }
    match conn.query_row(
        &format!("SELECT {ENTRY_COLUMNS} FROM entries WHERE id=?1"),
        [id],
        entry_from_row,
    ) {
        Ok(mut entry) => match attach_tags(&conn, &mut entry) {
            Ok(()) => {
                apply_eh_title_preference(&s, &mut entry);
                Json(entry).into_response()
            }
            Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
        },
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

#[derive(Debug, Default)]
struct EntryPatch {
    custom_title: Option<Option<String>>,
    note: Option<String>,
    local_tags: Option<Vec<String>>,
    hidden_tags: Option<Vec<String>>,
}

impl EntryPatch {
    fn parse(value: &Value) -> Result<Self, String> {
        if !value.is_object() {
            return Err("expected an object".into());
        }
        let raw: RawEntryPatch =
            serde_json::from_value(value.clone()).map_err(|_| "expected an object".to_owned())?;
        let custom_title = match raw.custom_title.selected(&raw.custom_title_snake) {
            Some(Value::Null) => Some(None),
            Some(Value::String(value)) => Some(if value.trim().is_empty() {
                None
            } else {
                Some(value.trim().to_owned())
            }),
            Some(_) => return Err("customTitle must be a string or null".into()),
            None => None,
        };
        let note = match raw.note.selected(&SuppliedValue::Missing) {
            Some(Value::String(value)) => Some(value.clone()),
            Some(_) => return Err("note must be a string".into()),
            None => None,
        };
        let local_tags = parse_patch_tags(&raw.local_tags, &raw.local_tags_snake, "localTags")?;
        let hidden_tags = parse_patch_tags(&raw.hidden_tags, &raw.hidden_tags_snake, "hiddenTags")?;
        Ok(Self {
            custom_title,
            note,
            local_tags,
            hidden_tags,
        })
    }

    fn is_empty(&self) -> bool {
        self.custom_title.is_none()
            && self.note.is_none()
            && self.local_tags.is_none()
            && self.hidden_tags.is_none()
    }
}

#[derive(Default)]
enum SuppliedValue {
    #[default]
    Missing,
    Present(Value),
}

impl SuppliedValue {
    fn selected<'a>(&'a self, fallback: &'a Self) -> Option<&'a Value> {
        self.value().or_else(|| fallback.value())
    }

    fn value(&self) -> Option<&Value> {
        match self {
            Self::Missing => None,
            Self::Present(value) => Some(value),
        }
    }
}

impl<'de> Deserialize<'de> for SuppliedValue {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        Value::deserialize(deserializer).map(Self::Present)
    }
}

#[derive(Default, Deserialize)]
struct RawEntryPatch {
    #[serde(rename = "customTitle", default)]
    custom_title: SuppliedValue,
    #[serde(rename = "custom_title", default)]
    custom_title_snake: SuppliedValue,
    #[serde(default)]
    note: SuppliedValue,
    #[serde(rename = "localTags", default)]
    local_tags: SuppliedValue,
    #[serde(rename = "local_tags", default)]
    local_tags_snake: SuppliedValue,
    #[serde(rename = "hiddenTags", default)]
    hidden_tags: SuppliedValue,
    #[serde(rename = "hidden_tags", default)]
    hidden_tags_snake: SuppliedValue,
}

fn parse_patch_tags(
    camel: &SuppliedValue,
    snake: &SuppliedValue,
    name: &str,
) -> Result<Option<Vec<String>>, String> {
    let Some(value) = camel.selected(snake) else {
        return Ok(None);
    };
    let Some(values) = value.as_array() else {
        return Err(format!("{name} must be an array"));
    };
    let mut tags = Vec::new();
    for value in values {
        let Some(value) = value.as_str() else {
            return Err(format!("{name} values must be strings"));
        };
        let tag = normalize_tag(value)?;
        if !tags.contains(&tag) {
            tags.push(tag);
        }
    }
    Ok(Some(tags))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Entry {
    id: String,
    root_id: String,
    relative_path: String,
    status: String,
    title: String,
    custom_title: Option<String>,
    note: String,
    page_count: i64,
    file_size: Option<i64>,
    file_mtime: Option<i64>,
    cover_key: Option<String>,
    cover_sha1: Option<String>,
    eh_gid: Option<String>,
    eh_token: Option<String>,
    eh_domain: Option<String>,
    eh_title: Option<String>,
    eh_title_jpn: Option<String>,
    eh_display_title: Option<String>,
    eh_bind_source: Option<String>,
    eh_refreshed_at: Option<i64>,
    eh_error: Option<String>,
    open_count: i64,
    last_opened_at: Option<i64>,
    created_at: i64,
    updated_at: i64,
    index_error: Option<String>,
    effective_title: String,
    tags: Vec<String>,
    eh_tags: Vec<String>,
    local_tags: Vec<String>,
    hidden_tags: Vec<String>,
}

fn entry_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Entry> {
    Ok(Entry {
        id: row.get(0)?,
        root_id: row.get(1)?,
        relative_path: row.get(2)?,
        status: row.get(3)?,
        title: row.get(4)?,
        custom_title: row.get(5)?,
        note: row.get(6)?,
        page_count: row.get(7)?,
        file_size: row.get(8)?,
        file_mtime: row.get(9)?,
        cover_key: row.get(10)?,
        cover_sha1: row.get(11)?,
        eh_gid: row.get(12)?,
        eh_token: row.get(13)?,
        eh_domain: row.get(14)?,
        eh_title: row.get(15)?,
        eh_title_jpn: row.get(16)?,
        eh_display_title: None,
        eh_bind_source: row.get(23)?,
        eh_refreshed_at: row.get(17)?,
        eh_error: row.get(18)?,
        open_count: row.get(19)?,
        last_opened_at: row.get(20)?,
        created_at: row.get(21)?,
        updated_at: row.get(22)?,
        index_error: row.get(24)?,
        effective_title: String::new(),
        tags: Vec::new(),
        eh_tags: Vec::new(),
        local_tags: Vec::new(),
        hidden_tags: Vec::new(),
    })
}
#[derive(Deserialize)]
pub(super) struct OpenInput {
    #[serde(alias = "eventId")]
    event_id: String,
    #[serde(alias = "openedAt")]
    opened_at: i64,
    #[serde(default, alias = "versionId")]
    version_id: Option<String>,
}

#[derive(Serialize)]
struct OpenStats {
    open_count: i64,
    last_opened_at: Option<i64>,
}
pub(super) async fn open_entry(
    State(s): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(input): Json<OpenInput>,
) -> Response {
    let mut conn = match s.db.lock() {
        Ok(c) => c,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"),
    };
    let tx = match conn.transaction() {
        Ok(t) => t,
        Err(e) => return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    };
    let version_id = match input.version_id {
        Some(version_id) => version_id,
        None => match tx.query_row(REPRESENTATIVE_VERSION_QUERY, [&id], |row| {
            row.get::<_, String>(0)
        }) {
            Ok(version_id) => version_id,
            Err(rusqlite::Error::QueryReturnedNoRows) => {
                return err(StatusCode::NOT_FOUND, "entry not found");
            }
            Err(error) => return err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
        },
    };
    let belongs = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM versions WHERE id=?1 AND book_id=?2)",
        params![version_id, id],
        |row| row.get::<_, bool>(0),
    );
    if !matches!(belongs, Ok(true)) {
        return err(StatusCode::NOT_FOUND, "version not found for this entry");
    }
    let inserted = match tx.execute(
        "INSERT OR IGNORE INTO open_events(id,book_id,version_id,opened_at) VALUES(?1,?2,?3,?4)",
        params![input.event_id, id, version_id, input.opened_at],
    ) {
        Ok(n) => n,
        Err(e) => return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    };
    if inserted > 0 {
        if let Err(e) = tx.execute(
            "UPDATE books SET \
             open_count=open_count+1, \
             last_opened_at=CASE \
                 WHEN last_opened_at IS NULL OR last_opened_at<?1 THEN ?1 \
                 ELSE last_opened_at \
             END, \
             updated_at=?2 \
             WHERE id=?3",
            params![input.opened_at, now(), id],
        ) {
            return err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
        }
    }
    match tx.query_row(
        "SELECT open_count,last_opened_at FROM entries WHERE id=?1",
        [id],
        |row| {
            Ok(OpenStats {
                open_count: row.get(0)?,
                last_opened_at: row.get(1)?,
            })
        },
    ) {
        Ok(v) => {
            if let Err(e) = tx.commit() {
                err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string())
            } else {
                Json(v).into_response()
            }
        }
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

pub(super) enum EntryValueError {
    NotFound,
    Internal(String),
}

pub(super) fn entry_value(s: &AppState, id: &str) -> Result<Value, EntryValueError> {
    let conn = match s.db.lock() {
        Ok(c) => c,
        Err(_) => return Err(EntryValueError::Internal("database unavailable".into())),
    };
    match conn.query_row(
        "SELECT v.id,b.id,v.root_id,v.relative_path,v.status,v.title,b.custom_title,b.note,v.page_count,v.file_size,v.file_mtime,v.cover_key,v.cover_sha1,v.eh_gid,v.eh_token,v.eh_domain,v.eh_title,v.eh_title_jpn,v.eh_refreshed_at,v.eh_error,b.open_count,b.last_opened_at,b.created_at,MAX(b.updated_at,v.updated_at),v.eh_bind_source,v.index_error FROM versions v JOIN books b ON b.id=v.book_id WHERE v.id=?1",
        [id],
        entry_from_version_row,
    ) {
        Ok((version_id, mut entry)) => {
            attach_version_tags(&conn, &mut entry, &version_id)
                .map_err(|error| EntryValueError::Internal(error.to_string()))?;
            apply_eh_title_preference(s, &mut entry);
            let mut value = serde_json::to_value(entry)
                .map_err(|error| EntryValueError::Internal(error.to_string()))?;
            value["versionId"] = json!(version_id);
            Ok(value)
        }
        Err(rusqlite::Error::QueryReturnedNoRows) => Err(EntryValueError::NotFound),
        Err(error) => Err(EntryValueError::Internal(error.to_string())),
    }
}

pub(super) fn entry_value_error_response(error: EntryValueError) -> Response {
    match error {
        EntryValueError::NotFound => err(StatusCode::NOT_FOUND, "entry not found"),
        EntryValueError::Internal(message) => err(StatusCode::INTERNAL_SERVER_ERROR, message),
    }
}

pub(super) fn get_entry_response(s: &AppState, id: &str) -> Response {
    match entry_value(s, id) {
        Ok(entry) => Json(entry).into_response(),
        Err(error) => entry_value_error_response(error),
    }
}

pub(super) fn representative_version_id(
    state: &AppState,
    book_id: &str,
) -> Result<String, Response> {
    let conn = state
        .db
        .lock()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"))?;
    conn.query_row(REPRESENTATIVE_VERSION_QUERY, [book_id], |row| row.get(0))
        .optional()
        .map_err(|error| err(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()))?
        .ok_or_else(|| err(StatusCode::NOT_FOUND, "entry not found"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        api::eh::save_eh_result_data,
        eh::{self, GalleryRef},
    };
    use rusqlite::{params_from_iter, types::Value as SqlValue};

    #[test]
    fn entry_patch_keeps_camel_case_precedence_and_normalizes_values() {
        let patch = EntryPatch::parse(&json!({
            "customTitle": "  Personal  ",
            "custom_title": 7,
            "note": "memo",
            "localTags": [" Group:A ", "group:a", "other"],
            "local_tags": null,
            "hiddenTags": [],
            "hidden_tags": false,
            "unknown": "ignored"
        }))
        .unwrap();

        assert_eq!(patch.custom_title, Some(Some("Personal".into())));
        assert_eq!(patch.note.as_deref(), Some("memo"));
        assert_eq!(
            patch.local_tags.as_ref().unwrap(),
            &vec!["group:a".to_owned(), "other".to_owned()]
        );
        assert_eq!(patch.hidden_tags.as_ref().unwrap(), &Vec::<String>::new());
    }

    #[test]
    fn entry_patch_distinguishes_clear_from_omitted_and_rejects_invalid_fields() {
        for value in [json!({"customTitle": null}), json!({"customTitle": "  "})] {
            assert_eq!(EntryPatch::parse(&value).unwrap().custom_title, Some(None));
        }
        assert_eq!(EntryPatch::parse(&json!({})).unwrap().custom_title, None);
        assert_eq!(
            EntryPatch::parse(&json!({"customTitle": 1})).unwrap_err(),
            "customTitle must be a string or null"
        );
        assert_eq!(
            EntryPatch::parse(&json!({"note": null})).unwrap_err(),
            "note must be a string"
        );
        assert_eq!(
            EntryPatch::parse(&json!({"localTags": [false]})).unwrap_err(),
            "localTags values must be strings"
        );
        assert!(
            EntryPatch::parse(&json!({"unknown": true}))
                .unwrap()
                .is_empty()
        );
    }

    fn seed_entry(conn: &rusqlite::Connection, id: &str, root: &str, path: &str, title: &str) {
        conn.execute(
            "INSERT INTO books(id,created_at,updated_at) VALUES(?1,0,0)",
            [id],
        )
        .unwrap();
        conn.execute("INSERT INTO versions(id,book_id,root_id,relative_path,status,title,created_at,updated_at) VALUES(?1,?1,?2,?3,'active',?4,0,0)", rusqlite::params![id,root,path,title]).unwrap();
    }

    #[test]
    fn eh_metadata_writes_store_nfkc_lowercase_tags() {
        let temp = tempfile::tempdir().unwrap();
        let state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
        {
            let conn = state.db.lock().unwrap();
            conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
                .unwrap();
            seed_entry(&conn, "book", "root", "book.zip", "Book");
            conn.execute("UPDATE versions SET eh_gid='1',eh_token='token',eh_domain='e-hentai.org' WHERE id='book'", []).unwrap();
        }
        let gallery = GalleryRef {
            gid: "1".into(),
            token: "token".into(),
            domain: "e-hentai.org".into(),
        };
        save_eh_result_data(
            &state,
            "book",
            &gallery,
            Ok(eh::Metadata {
                title: None,
                title_jpn: None,
                tags: vec!["Artist:Ａlice".into(), "uploader:MixedCase".into()],
            }),
            true,
        )
        .unwrap();
        let conn = state.db.lock().unwrap();
        let tags = conn
            .prepare("SELECT tag FROM version_tags ORDER BY tag")
            .unwrap()
            .query_map([], |row| row.get::<_, String>(0))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap();
        assert_eq!(tags, ["artist:alice", "uploader:mixedcase"]);
    }

    #[test]
    fn full_tag_filter_plans_use_both_tag_indexes_on_2000_books() {
        let temp = tempfile::tempdir().unwrap();
        let state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        for index in 0..2000 {
            let id = index.to_string();
            conn.execute(
                "INSERT INTO books(id,created_at,updated_at) VALUES(?1,0,0)",
                [&id],
            )
            .unwrap();
            conn.execute("INSERT INTO versions(id,book_id,root_id,relative_path,title,created_at,updated_at) VALUES(?1,?1,'root',?2,?1,0,0)", rusqlite::params![id, format!("{id}.zip")]).unwrap();
            conn.execute(
                "INSERT INTO version_tags VALUES(?1,'uploader:mixedcase')",
                [&id],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO version_tags VALUES(?1,'artist:example')",
                [&id],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO book_tags VALUES(?1,'uploader:mixedcase','hidden')",
                [&id],
            )
            .unwrap();
            if index == 50 {
                conn.execute("INSERT INTO version_tags VALUES(?1,'artist:rare')", [&id])
                    .unwrap();
                conn.execute(
                    "INSERT INTO book_tags VALUES(?1,'artist:example','hidden')",
                    [&id],
                )
                .unwrap();
            }
            if index == 51 {
                conn.execute(
                    "INSERT INTO book_tags VALUES(?1,'artist:example','local')",
                    [&id],
                )
                .unwrap();
            }
        }

        for tag in ["artist:example", "artist:rare"] {
            for exclude in [false, true] {
                let predicate = tag_filter_clause(2, exclude);
                let filter = format!("status=?1 AND {predicate}");
                let count = format!("SELECT count(*) FROM entries WHERE {filter}");
                let page = format!(
                    "SELECT {ENTRY_COLUMNS} FROM entries WHERE {filter} ORDER BY created_at DESC,id ASC LIMIT ?3 OFFSET ?4"
                );
                for sql in [count, page] {
                    let mut params =
                        vec![SqlValue::Text("active".into()), SqlValue::Text(tag.into())];
                    if sql.contains("OFFSET") {
                        params.push(SqlValue::Integer(100));
                        params.push(SqlValue::Integer(0));
                    }
                    let plan = conn
                        .prepare(&format!("EXPLAIN QUERY PLAN {sql}"))
                        .unwrap()
                        .query_map(params_from_iter(params.iter()), |row| {
                            row.get::<_, String>(3)
                        })
                        .unwrap()
                        .collect::<rusqlite::Result<Vec<_>>>()
                        .unwrap()
                        .join("\n");
                    let tag_plan = plan.split("CORRELATED SCALAR SUBQUERY").next().unwrap();
                    assert!(tag_plan.contains("LIST SUBQUERY"), "{plan}");
                    assert!(tag_plan.contains("idx_version_tags_tag"), "{plan}");
                    assert!(tag_plan.contains("idx_book_tags_tag"), "{plan}");
                }
            }
        }
    }

    #[test]
    fn entry_response_distinguishes_missing_rows_from_tag_database_errors() {
        let temp = tempfile::tempdir().unwrap();
        let state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
        let missing = get_entry_response(&state, "missing");
        assert_eq!(missing.status(), StatusCode::NOT_FOUND);

        state
            .db
            .lock()
            .unwrap()
            .execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(
            &state.db.lock().unwrap(),
            "entry",
            "root",
            "book.zip",
            "Book",
        );
        state
            .db
            .lock()
            .unwrap()
            .execute_batch("DROP TABLE version_tags")
            .unwrap();

        let tag_error = get_entry_detail_response(&state, "entry");
        assert_eq!(tag_error.status(), StatusCode::INTERNAL_SERVER_ERROR);
    }
}
