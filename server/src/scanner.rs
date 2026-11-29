use crate::{app::AppState, cover};
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};
use walkdir::WalkDir;

#[cfg(test)]
std::thread_local! {
    static SHA256_FILE_CALLS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanState {
    pub id: String,
    pub root_id: String,
    pub status: String,
    pub phase: String,
    pub found: usize,
    pub hashing_completed: usize,
    pub hashing_total: usize,
    pub indexed: usize,
    pub errors: Vec<String>,
    pub started_at: i64,
    pub finished_at: Option<i64>,
}

#[derive(Clone)]
struct VersionFact {
    status: String,
    sha256: Option<String>,
    size: Option<u64>,
    mtime: Option<i64>,
    index_error: Option<String>,
}

pub fn start(state: Arc<AppState>, root_id: String) -> Result<ScanState, String> {
    let (root, excludes) = {
        let conn = state.db.lock().map_err(|_| "database lock poisoned")?;
        conn.query_row(
            "SELECT server_path, exclusions_json FROM roots WHERE id=?1",
            [&root_id],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or("root not found")?
    };
    let mut scans = state.scans.lock().map_err(|_| "scan state lock poisoned")?;
    if scans
        .values()
        .any(|s| s.root_id == root_id && s.status == "running")
    {
        return Err("scan already running".into());
    }
    scans.retain(|_, scan| scan.root_id != root_id);
    let now = unix_now();
    let scan = ScanState {
        id: uuid::Uuid::new_v4().to_string(),
        root_id: root_id.clone(),
        status: "running".into(),
        phase: "discovering".into(),
        found: 0,
        hashing_completed: 0,
        hashing_total: 0,
        indexed: 0,
        errors: vec![],
        started_at: now,
        finished_at: None,
    };
    scans.insert(scan.id.clone(), scan.clone());
    drop(scans);
    let scan_id = scan.id.clone();
    tokio::task::spawn_blocking(move || {
        let result = run(&state, &root_id, Path::new(&root), &excludes, &scan_id);
        if let Ok(mut scans) = state.scans.lock() {
            if let Some(scan) = scans.get_mut(&scan_id) {
                match result {
                    Ok((found, indexed, errors)) => {
                        scan.found = found;
                        scan.indexed = indexed;
                        scan.errors = errors;
                        scan.status = "completed".into();
                        scan.phase = "complete".into();
                    }
                    Err(error) => {
                        scan.errors.push(error);
                        scan.status = "failed".into();
                        scan.phase = "failed".into();
                    }
                }
                scan.finished_at = Some(unix_now());
            }
        }
    });
    Ok(scan)
}

fn run(
    state: &AppState,
    root_id: &str,
    root: &Path,
    exclusions: &str,
    scan_id: &str,
) -> Result<(usize, usize, Vec<String>), String> {
    let _permit = state
        .scan_gate
        .blocking_acquire()
        .map_err(|_| "scan gate closed")?;
    if !root.is_dir() || fs::read_dir(root).is_err() {
        return Err("root directory is unavailable".into());
    }
    let excludes: HashSet<String> =
        serde_json::from_str(exclusions).map_err(|_| "invalid root exclusions")?;
    let mut archives = Vec::new();
    let mut blocked_paths = Vec::new();
    let mut errors = Vec::new();
    let walker = WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| {
            !(entry.depth() > 0
                && entry.file_type().is_dir()
                && excludes.contains(&entry.file_name().to_string_lossy().into_owned()))
        });
    for item in walker {
        let item = match item {
            Ok(item) => item,
            Err(error) => {
                let Some(path) = error.path() else {
                    return Err(format!("root traversal failed: {error}"));
                };
                if path == root {
                    return Err(format!("root directory is unavailable: {error}"));
                }
                errors.push(format!("path could not be traversed: {error}"));
                let disappeared = error
                    .io_error()
                    .is_some_and(|io_error| io_error.kind() == std::io::ErrorKind::NotFound);
                if !disappeared {
                    if let Ok(relative) = relative_path(root, path) {
                        blocked_paths.push(relative);
                    }
                }
                continue;
            }
        };
        if item.file_type().is_file()
            && item
                .path()
                .extension()
                .is_some_and(|x| x.eq_ignore_ascii_case("zip"))
        {
            archives.push(item.into_path());
        }
    }
    update_scan(state, scan_id, |scan| {
        scan.found = archives.len();
        scan.errors.extend(errors.iter().cloned());
    });
    process_archives(
        state,
        root_id,
        root,
        archives,
        blocked_paths,
        &excludes,
        errors,
        scan_id,
    )
}

fn update_scan(state: &AppState, scan_id: &str, update: impl FnOnce(&mut ScanState)) {
    if scan_id.is_empty() {
        return;
    }
    if let Ok(mut scans) = state.scans.lock() {
        if let Some(scan) = scans.get_mut(scan_id) {
            update(scan);
        }
    }
}

fn complete_hash(state: &AppState, scan_id: &str) {
    update_scan(state, scan_id, |scan| scan.hashing_completed += 1);
}

fn process_archives(
    state: &AppState,
    root_id: &str,
    root: &Path,
    archives: Vec<PathBuf>,
    blocked_paths: Vec<String>,
    excluded_dirs: &HashSet<String>,
    errors: Vec<String>,
    scan_id: &str,
) -> Result<(usize, usize, Vec<String>), String> {
    let mut archives = archives;
    archives.sort();
    let facts = {
        let conn = state.db.lock().map_err(|_| "database lock poisoned")?;
        let mut stmt = conn.prepare("SELECT relative_path,status,file_sha256,file_size,file_mtime,index_error FROM versions WHERE root_id=?1").map_err(|error| error.to_string())?;
        stmt.query_map([root_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                VersionFact {
                    status: row.get(1)?,
                    sha256: row.get(2)?,
                    size: row.get(3)?,
                    mtime: row.get(4)?,
                    index_error: row.get(5)?,
                },
            ))
        })
        .map_err(|error| error.to_string())?
        .collect::<Result<HashMap<_, _>, _>>()
        .map_err(|error| error.to_string())?
    };
    let mut seen = HashSet::new();
    let mut files = Vec::new();
    let mut hashes = HashMap::new();
    let mut errors = errors;
    update_scan(state, scan_id, |scan| {
        scan.phase = "hashing".into();
        scan.hashing_total = archives.len();
    });
    for path in &archives {
        let relative = match relative_path(root, path) {
            Ok(relative) => relative,
            Err(error) => {
                let error = format!("archive skipped: {error}");
                errors.push(error.clone());
                update_scan(state, scan_id, |scan| scan.errors.push(error));
                complete_hash(state, scan_id);
                continue;
            }
        };
        seen.insert(relative.clone());
        let metadata = match fs::metadata(path) {
            Ok(metadata) => metadata,
            Err(error) => {
                let error = format!("archive skipped: {error}");
                errors.push(error.clone());
                update_scan(state, scan_id, |scan| scan.errors.push(error));
                complete_hash(state, scan_id);
                continue;
            }
        };
        let size = metadata.len();
        let modified = file_mtime(&metadata);
        let digest = match facts.get(&relative) {
            Some(fact)
                if fact.status == "active"
                    && fact.index_error.is_none()
                    && fact.size == Some(size)
                    && fact.mtime == Some(modified)
                    && fact.sha256.is_some() =>
            {
                fact.sha256.clone().unwrap()
            }
            _ => match sha256_file(path) {
                Ok(hash) => hash,
                Err(error) => {
                    if facts.get(&relative).is_some_and(|fact| {
                        fact.index_error.is_some()
                            || fact.size.is_some_and(|old_size| old_size != size)
                            || fact.mtime.is_some_and(|old_mtime| old_mtime != modified)
                    }) {
                        let previous = {
                            let conn = state.db.lock().map_err(|e| e.to_string())?;
                            conn.query_row(
                                "SELECT id,book_id,cover_key FROM versions WHERE root_id=?1 AND relative_path=?2",
                                params![root_id, relative],
                                |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, Option<String>>(2)?)),
                            )
                            .optional()
                            .map_err(|e| e.to_string())?
                        };
                        if let Some((id, book_id, old_cover)) = previous {
                            let cover_lock = state.cover_lock(&id);
                            let _cover_guard = cover_lock.blocking_lock();
                            record_index_failure(
                                state, &id, &book_id, old_cover, size, modified, None, &error,
                            )?;
                        }
                    }
                    let error = format!("archive skipped: {error}");
                    errors.push(error.clone());
                    update_scan(state, scan_id, |scan| scan.errors.push(error));
                    complete_hash(state, scan_id);
                    continue;
                }
            },
        };
        hashes.insert(relative.clone(), (digest.clone(), size, modified));
        files.push((path.clone(), relative, size, modified, digest));
        complete_hash(state, scan_id);
    }
    update_scan(state, scan_id, |scan| scan.phase = "indexing".into());
    backfill_hashes(state, root_id, &hashes, &facts)?;
    if errors.is_empty() && blocked_paths.is_empty() {
        recognize_renames(state, root_id, &seen, excluded_dirs, &files, &facts)?;
    }
    let mut indexed = 0;
    for (path, relative, size, modified, digest) in &files {
        match process_one(state, root_id, path, relative, *size, *modified, digest) {
            Ok(changed) => {
                if changed {
                    indexed += 1;
                    update_scan(state, scan_id, |scan| scan.indexed = indexed);
                }
            }
            Err(e) => {
                let error = format!("archive skipped: {e}");
                errors.push(error.clone());
                update_scan(state, scan_id, |scan| scan.errors.push(error));
            }
        }
    }
    {
        let existing = {
            let conn = state.db.lock().map_err(|_| "database lock poisoned")?;
            let mut stmt = conn
                .prepare(
                    "SELECT id,relative_path,cover_key FROM versions \
                     WHERE root_id=?1 AND status='active'",
                )
                .map_err(|e| e.to_string())?;
            stmt.query_map([root_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<String>>(2)?,
                ))
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?
        };
        for (id, relative, cover_key) in existing {
            let path_is_blocked = blocked_paths.iter().any(|prefix| {
                relative == *prefix
                    || relative
                        .strip_prefix(prefix)
                        .is_some_and(|remainder| remainder.starts_with('/'))
            });
            if !seen.contains(&relative) && !path_is_blocked {
                let cover_lock = state.cover_lock(&id);
                let _cover_guard = cover_lock.blocking_lock();
                let conn = state.db.lock().map_err(|_| "database lock poisoned")?;
                let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
                tx.execute(
                    "UPDATE versions SET status='missing',index_error=NULL,updated_at=?1 \
                     WHERE root_id=?2 AND relative_path=?3",
                    params![unix_now(), root_id, relative],
                )
                .map_err(|e| e.to_string())?;
                if let Some(key) = cover_key {
                    let _ = fs::remove_file(state.covers_dir.join(key));
                }
                tx.commit().map_err(|e| e.to_string())?;
            }
        }
    }
    Ok((archives.len(), indexed, errors))
}

fn file_mtime(metadata: &fs::Metadata) -> i64 {
    metadata
        .modified()
        .unwrap_or(UNIX_EPOCH)
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

fn record_index_failure(
    state: &AppState,
    id: &str,
    book_id: &str,
    old_cover: Option<String>,
    size: u64,
    modified: i64,
    file_sha256: Option<&str>,
    error: &str,
) -> Result<(), String> {
    let now = unix_now();
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "UPDATE versions SET status='active',page_count=0,file_size=?1,file_mtime=?2,file_sha256=?3,cover_key=NULL,cover_sha1=NULL,cover_hash_version=0,index_error=?4,updated_at=?5 WHERE id=?6",
        params![size, modified, file_sha256, error, now, id],
    )
    .map_err(|e| e.to_string())?;
    tx.execute(
        "UPDATE books SET updated_at=?1 WHERE id=?2",
        params![now, book_id],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    drop(conn);
    if let Some(old) = old_cover {
        let _ = fs::remove_file(state.covers_dir.join(old));
    }
    Ok(())
}

fn sha256_file(path: &Path) -> Result<String, String> {
    #[cfg(test)]
    SHA256_FILE_CALLS.with(|calls| calls.set(calls.get() + 1));
    let mut file = fs::File::open(path).map_err(|error| error.to_string())?;
    let mut digest = ring::digest::Context::new(&ring::digest::SHA256);
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = file.read(&mut buffer).map_err(|error| error.to_string())?;
        if read == 0 {
            break;
        }
        digest.update(&buffer[..read]);
    }
    Ok(hex::encode(digest.finish().as_ref()))
}

fn backfill_hashes(
    state: &AppState,
    root_id: &str,
    hashes: &HashMap<String, (String, u64, i64)>,
    facts: &HashMap<String, VersionFact>,
) -> Result<(), String> {
    let to_backfill: Vec<_> = hashes
        .iter()
        .filter(|(relative, (_, size, mtime))| {
            facts.get(*relative).is_some_and(|fact| {
                fact.sha256.is_none() && fact.size == Some(*size) && fact.mtime == Some(*mtime)
            })
        })
        .collect();
    if to_backfill.is_empty() {
        return Ok(());
    }
    let conn = state.db.lock().map_err(|_| "database lock poisoned")?;
    let tx = conn
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    for (relative, (hash, _, _)) in to_backfill {
        tx.execute("UPDATE versions SET file_sha256=?1 WHERE root_id=?2 AND relative_path=?3 AND file_sha256 IS NULL", params![hash, root_id, relative]).map_err(|error| error.to_string())?;
    }
    tx.commit().map_err(|error| error.to_string())
}

fn recognize_renames(
    state: &AppState,
    root_id: &str,
    seen: &HashSet<String>,
    excluded_dirs: &HashSet<String>,
    files: &[(PathBuf, String, u64, i64, String)],
    facts: &HashMap<String, VersionFact>,
) -> Result<(), String> {
    let mut old_counts: HashMap<(String, u64), Vec<Option<String>>> = HashMap::new();
    let mut candidates: HashMap<(String, u64), Vec<String>> = HashMap::new();
    for (path, fact) in facts {
        if !seen.contains(path) {
            if let (Some(hash), Some(size)) = (&fact.sha256, fact.size) {
                let source = (!under_excluded_directory(path, excluded_dirs)).then(|| path.clone());
                old_counts
                    .entry((hash.clone(), size))
                    .or_default()
                    .push(source);
            }
        }
    }
    let mut present_counts: HashMap<(String, u64), usize> = HashMap::new();
    for (_, relative, size, _, hash) in files {
        let fingerprint = (hash.clone(), *size);
        *present_counts.entry(fingerprint.clone()).or_default() += 1;
        if !facts.contains_key(relative) {
            candidates
                .entry(fingerprint)
                .or_default()
                .push(relative.clone());
        }
    }
    let matches: Vec<_> = old_counts
        .into_iter()
        .filter_map(|(fingerprint, old_paths)| {
            let new_paths = candidates.get(&fingerprint)?;
            (old_paths.len() == 1
                && old_paths[0].is_some()
                && new_paths.len() == 1
                && present_counts.get(&fingerprint) == Some(&1))
            .then(|| (old_paths[0].clone().unwrap(), new_paths[0].clone()))
        })
        .collect();
    if matches.is_empty() {
        return Ok(());
    }
    let conn = state.db.lock().map_err(|_| "database lock poisoned")?;
    let tx = conn
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    for (old, new) in matches {
        let title = Path::new(&new)
            .file_stem()
            .and_then(|stem| stem.to_str())
            .ok_or("archive filename is not UTF-8")?;
        tx.execute("UPDATE versions SET relative_path=?1,title=?2,status='active' WHERE root_id=?3 AND relative_path=?4", params![new, title, root_id, old]).map_err(|error| error.to_string())?;
    }
    tx.commit().map_err(|error| error.to_string())
}

fn under_excluded_directory(path: &str, excluded_dirs: &HashSet<String>) -> bool {
    let mut components = path.split('/').peekable();
    while let Some(component) = components.next() {
        if components.peek().is_some() && excluded_dirs.contains(component) {
            return true;
        }
    }
    false
}

pub(crate) fn relative_path(root: &Path, path: &Path) -> Result<String, String> {
    path.strip_prefix(root)
        .map_err(|e| e.to_string())?
        .components()
        .map(|component| match component {
            std::path::Component::Normal(name) => name
                .to_str()
                .map(str::to_owned)
                .ok_or_else(|| "archive path cannot be represented as UTF-8".to_string()),
            _ => Err("archive path cannot be represented as a relative path".to_string()),
        })
        .collect::<Result<Vec<_>, _>>()
        .map(|parts| parts.join("/"))
}

fn process_one(
    state: &AppState,
    root_id: &str,
    path: &Path,
    relative: &str,
    size: u64,
    modified: i64,
    file_sha256: &str,
) -> Result<bool, String> {
    let existing_id = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        conn.query_row(
            "SELECT id FROM versions WHERE root_id=?1 AND relative_path=?2",
            params![root_id, relative],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
    };
    let cover_lock = existing_id.as_deref().map(|id| state.cover_lock(id));
    let _cover_guard = cover_lock.as_ref().map(|lock| lock.blocking_lock());
    let title = PathBuf::from(relative)
        .file_stem()
        .and_then(|s| s.to_str())
        .ok_or("archive filename is not UTF-8")?
        .to_owned();
    let (id, book_id, old_cover, skip, needs_update, is_new) = {
        let conn = state.db.lock().map_err(|_| "database lock poisoned")?;
        let old=conn.query_row("SELECT id,cover_key,status,file_sha256,file_size,file_mtime,cover_hash_version,book_id,index_error FROM versions WHERE root_id=?1 AND relative_path=?2",params![root_id,relative],|r|Ok((r.get::<_,String>(0)?,r.get::<_,Option<String>>(1)?,r.get::<_,String>(2)?,r.get::<_,Option<String>>(3)?,r.get::<_,Option<u64>>(4)?,r.get::<_,Option<i64>>(5)?,r.get::<_,i64>(6)?,r.get::<_,String>(7)?,r.get::<_,Option<String>>(8)?))).optional().map_err(|e|e.to_string())?;
        if let Some((
            id,
            key,
            status,
            old_hash,
            old_size,
            old_mtime,
            hash_version,
            book_id,
            index_error,
        )) = old
        {
            let intact = key
                .as_ref()
                .is_some_and(|k| state.covers_dir.join(k).is_file());
            (
                id,
                book_id,
                key,
                old_hash.as_deref() == Some(file_sha256)
                    && old_size == Some(size)
                    && old_mtime == Some(modified)
                    && hash_version == 1
                    && index_error.is_none()
                    && intact,
                status != "active" || old_size != Some(size) || old_mtime != Some(modified),
                false,
            )
        } else {
            let id = uuid::Uuid::new_v4().to_string();
            (id.clone(), id, None, false, false, true)
        }
    };
    if skip {
        if needs_update {
            let conn = state.db.lock().map_err(|_| "database lock poisoned")?;
            conn.execute(
                "UPDATE versions SET status='active',file_size=?1,file_mtime=?2,file_sha256=?3 WHERE root_id=?4 AND relative_path=?5",
                params![size, modified, file_sha256, root_id, relative],
            ).map_err(|error| error.to_string())?;
        }
        return Ok(false);
    }
    let cover_result = {
        let _generation_permit = Arc::clone(&state.cover_generation_gate)
            .blocking_acquire_owned()
            .map_err(|_| "cover generation is unavailable")?;
        cover::extract(path, &state.covers_dir, &id, modified, size)
    };
    let cover = match cover_result {
        Ok(cover) => cover,
        Err(error) if !is_new => {
            record_index_failure(
                state,
                &id,
                &book_id,
                old_cover,
                size,
                modified,
                Some(file_sha256),
                &error,
            )?;
            return Err(error);
        }
        Err(error) => return Err(error),
    };
    let now = unix_now();
    let mut conn = state.db.lock().map_err(|_| "database lock poisoned")?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    if is_new {
        tx.execute(
            "INSERT INTO books(id,created_at,updated_at) VALUES(?1,?2,?2)",
            params![book_id, now],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.execute("INSERT INTO versions(id,book_id,root_id,relative_path,status,title,page_count,file_size,file_mtime,file_sha256,cover_key,cover_sha1,cover_hash_version,created_at,updated_at) VALUES(?1,?1,?2,?3,'active',?4,?5,?6,?7,?8,?9,?10,1,?11,?11) ON CONFLICT(root_id,relative_path) DO UPDATE SET status='active',title=excluded.title,page_count=excluded.page_count,file_size=excluded.file_size,file_mtime=excluded.file_mtime,file_sha256=excluded.file_sha256,cover_key=excluded.cover_key,cover_sha1=excluded.cover_sha1,cover_hash_version=1,index_error=NULL,updated_at=excluded.updated_at",params![id,root_id,relative,title,cover.pages as i64,size,modified,file_sha256,cover.key,cover.sha1,now]).map_err(|e|e.to_string())?;
    tx.execute(
        "UPDATE books SET updated_at=?1 WHERE id=(SELECT book_id FROM versions WHERE id=?2)",
        params![now, id],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    drop(conn);
    if let Some(old) = old_cover {
        if old != cover.key {
            let _ = fs::remove_file(state.covers_dir.join(old));
        }
    }
    Ok(true)
}

#[cfg(test)]
fn insert_book_and_version(
    conn: &rusqlite::Connection,
    id: &str,
    root_id: &str,
    relative_path: &str,
    status: &str,
    title: &str,
) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO books(id,created_at,updated_at) VALUES(?1,0,0)",
        [id],
    )?;
    conn.execute(
        "INSERT INTO versions(id,book_id,root_id,relative_path,status,title,created_at,updated_at) VALUES(?1,?1,?2,?3,?4,?5,0,0)",
        params![id, root_id, relative_path, status, title],
    )?;
    Ok(())
}

pub fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb};
    use sha1::Digest;
    use std::io::{Read, Write};
    use zip::{ZipArchive, ZipWriter, write::SimpleFileOptions};

    fn archive(path: &Path, pages: &[(&str, [u8; 3])]) {
        let file = fs::File::create(path).unwrap();
        let mut zip = ZipWriter::new(file);
        for (name, color) in pages {
            let image = image::DynamicImage::ImageRgb8(ImageBuffer::from_pixel(2, 2, Rgb(*color)));
            let mut bytes = Vec::new();
            image
                .write_to(
                    &mut std::io::Cursor::new(&mut bytes),
                    image::ImageFormat::Png,
                )
                .unwrap();
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(&bytes).unwrap();
        }
        zip.finish().unwrap();
    }

    #[test]
    fn replacement_missing_and_reappearance_preserve_identity_and_metadata() {
        let temp = tempfile::tempdir().unwrap();
        let data = temp.path().join("data");
        let root = temp.path().join("library");
        fs::create_dir(&root).unwrap();
        let book = root.join("book.zip");
        archive(&book, &[("10.png", [0, 0, 255]), ("2.png", [255, 0, 0])]);
        let state = AppState::open(data, None).unwrap();
        let conn = state.db.lock().unwrap();
        conn.execute(
            "INSERT INTO roots VALUES('root','root',?1,'[]',0)",
            [root.to_string_lossy().as_ref()],
        )
        .unwrap();
        drop(conn);
        let (found, indexed, errors) = run(&state, "root", &root, "[]", "").unwrap();
        assert_eq!((found, indexed), (1, 1));
        assert!(errors.is_empty());
        let conn = state.db.lock().unwrap();
        let (id, key, hash, pages): (String, String, String, i64) = conn
            .query_row(
                "SELECT id,cover_key,cover_sha1,page_count FROM entries",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap();
        assert_eq!(pages, 2);
        let mut z = ZipArchive::new(fs::File::open(&book).unwrap()).unwrap();
        let mut raw = Vec::new();
        z.by_name("2.png").unwrap().read_to_end(&mut raw).unwrap();
        assert_eq!(hash, hex::encode(sha1::Sha1::digest(&raw)));
        conn.execute("UPDATE books SET custom_title='kept',note='kept',open_count=7,last_opened_at=9 WHERE id=?1",[&id]).unwrap();
        conn.execute(
            "UPDATE versions SET eh_gid='g',eh_token='t',eh_domain='e-hentai.org' WHERE book_id=?1",
            [&id],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO book_tags VALUES(?1,'artist:kept','local')",
            [&id],
        )
        .unwrap();
        conn.execute("INSERT INTO version_tags VALUES(?1,'language:kept')", [&id])
            .unwrap();
        conn.execute("INSERT INTO open_events VALUES('event',?1,?1,10)", [&id])
            .unwrap();
        drop(conn);
        let repair = temp.path().join("repair.zip");
        archive(
            &repair,
            &[
                ("1.png", [0, 255, 0]),
                ("2.png", [0, 0, 0]),
                ("3.png", [50, 50, 50]),
            ],
        );
        let repair_bytes = fs::read(&repair).unwrap();
        fs::remove_file(&repair).unwrap();
        fs::write(&book, vec![0; repair_bytes.len()]).unwrap();
        let (found, indexed, errors) = run(&state, "root", &root, "[]", "").unwrap();
        assert_eq!((found, indexed), (1, 0));
        assert_eq!(errors.len(), 1);
        let failed_modified = fs::metadata(&book).unwrap().modified().unwrap();
        let failed_mtime = file_mtime(&fs::metadata(&book).unwrap());
        let conn = state.db.lock().unwrap();
        let (failed_id, status, pages, size, file_sha256, cover, cover_sha1, hash_version, error, title, note, count, last_opened): (
            String, String, i64, Option<i64>, Option<String>, Option<String>, Option<String>, i64, Option<String>, String, String, i64, Option<i64>,
        ) = conn.query_row(
            "SELECT v.id,v.status,v.page_count,v.file_size,v.file_sha256,v.cover_key,v.cover_sha1,v.cover_hash_version,v.index_error,b.custom_title,b.note,b.open_count,b.last_opened_at FROM versions v JOIN books b ON b.id=v.book_id WHERE v.id=?1",
            [&id],
            |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?,r.get(6)?,r.get(7)?,r.get(8)?,r.get(9)?,r.get(10)?,r.get(11)?,r.get(12)?)),
        ).unwrap();
        assert_eq!(failed_id, id);
        assert_eq!(status, "active");
        assert_eq!(
            (pages, cover.clone(), cover_sha1, hash_version),
            (0, None, None, 0)
        );
        assert_eq!(file_sha256, Some(sha256_file(&book).unwrap()));
        assert_eq!(size, Some(repair_bytes.len() as i64));
        assert!(error.as_deref().is_some_and(|error| !error.is_empty()));
        assert_eq!(
            (title.as_str(), note.as_str(), count, last_opened),
            ("kept", "kept", 7, Some(9))
        );
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM book_tags WHERE book_id=?1",
                [&id],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            1
        );
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM version_tags WHERE version_id=?1",
                [&id],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            1
        );
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM open_events WHERE book_id=?1",
                [&id],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            1
        );
        assert_eq!(
            conn.query_row("SELECT index_error FROM entries WHERE id=?1", [&id], |r| {
                r.get::<_, Option<String>>(0)
            })
            .unwrap(),
            error
        );
        assert!(!state.covers_dir.join(&key).exists());
        drop(conn);
        let renamed = root.join("renamed.zip");
        fs::rename(&book, &renamed).unwrap();
        let (found, indexed, errors) = run(&state, "root", &root, "[]", "").unwrap();
        assert_eq!((found, indexed, errors.len()), (1, 0, 1));
        let conn = state.db.lock().unwrap();
        let (found_book, found_version, path, digest, title, note, count, last_opened): (
            String,
            String,
            String,
            Option<String>,
            Option<String>,
            String,
            i64,
            Option<i64>,
        ) = conn
            .query_row(
                "SELECT b.id,v.id,v.relative_path,v.file_sha256,b.custom_title,b.note,b.open_count,b.last_opened_at FROM versions v JOIN books b ON b.id=v.book_id WHERE v.id=?1",
                [&id],
                |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?,r.get(6)?,r.get(7)?)),
            )
            .unwrap();
        assert_eq!((found_book, found_version), (id.clone(), id.clone()));
        assert_eq!(path, "renamed.zip");
        assert_eq!(digest, file_sha256);
        assert_eq!(
            (title.as_deref(), note.as_str(), count, last_opened),
            (Some("kept"), "kept", 7, Some(9))
        );
        drop(conn);
        fs::remove_file(&renamed).unwrap();
        run(&state, "root", &root, "[]", "").unwrap();
        let conn = state.db.lock().unwrap();
        let (status, index_error): (String, Option<String>) = conn
            .query_row(
                "SELECT status,index_error FROM versions WHERE id=?1",
                [&id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!((status.as_str(), index_error), ("missing", None));
        drop(conn);
        fs::write(&renamed, &repair_bytes).unwrap();
        fs::File::options()
            .write(true)
            .open(&renamed)
            .unwrap()
            .set_times(fs::FileTimes::new().set_modified(failed_modified))
            .unwrap();
        assert_eq!(
            fs::metadata(&renamed).unwrap().len(),
            repair_bytes.len() as u64
        );
        assert_eq!(file_mtime(&fs::metadata(&renamed).unwrap()), failed_mtime);
        let repaired_sha256 = sha256_file(&renamed).unwrap();
        SHA256_FILE_CALLS.with(|calls| calls.set(0));
        let (found, indexed, errors) = run(&state, "root", &root, "[]", "").unwrap();
        assert_eq!((found, indexed), (1, 1));
        assert!(errors.is_empty());
        SHA256_FILE_CALLS.with(|calls| assert_eq!(calls.get(), 1));
        {
            let c = state.db.lock().unwrap();
            let (new_id, new_key, pages, title, note, gid, count, last_opened, index_error): (
                String, String, i64, String, String, String, i64, i64, Option<String>,
            ) = c
                .query_row(
                    "SELECT id,cover_key,page_count,custom_title,note,eh_gid,open_count,last_opened_at,index_error FROM entries",
                    [],
                    |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?,r.get(6)?,r.get(7)?,r.get(8)?)),
                )
                .unwrap();
            assert_eq!(new_id, id);
            assert_ne!(new_key, key);
            assert_eq!(pages, 3);
            assert_eq!(
                (title.as_str(), note.as_str(), gid.as_str(), count),
                ("kept", "kept", "g", 7)
            );
            assert_eq!(last_opened, 9);
            assert_eq!(index_error, None);
            assert_eq!(
                c.query_row(
                    "SELECT id,relative_path,file_sha256 FROM versions WHERE book_id=?1",
                    [&id],
                    |row| Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, Option<String>>(2)?
                    )),
                )
                .unwrap(),
                (id.clone(), "renamed.zip".to_string(), Some(repaired_sha256))
            );
            assert_eq!(
                c.query_row(
                    "SELECT count(*) FROM book_tags WHERE book_id=?1 AND origin='local'",
                    [&id],
                    |r| r.get::<_, i64>(0)
                )
                .unwrap(),
                1
            );
        }
        assert_eq!(
            state
                .db
                .lock()
                .unwrap()
                .query_row("SELECT status FROM entries", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "active"
        );
        fs::remove_dir_all(&root).unwrap();
        assert!(run(&state, "root", &root, "[]", "").is_err());
        assert_eq!(
            state
                .db
                .lock()
                .unwrap()
                .query_row("SELECT status FROM entries", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "active"
        );
    }

    #[test]
    fn exclusions_are_applied_before_walking() {
        let temp = tempfile::tempdir().unwrap();
        let data = temp.path().join("data");
        let root = temp.path().join("library");
        fs::create_dir_all(root.join("skip")).unwrap();
        archive(&root.join("skip/a.zip"), &[("1.png", [1, 2, 3])]);
        let state = AppState::open(data, None).unwrap();
        state
            .db
            .lock()
            .unwrap()
            .execute(
                "INSERT INTO roots VALUES('root','root',?1,'[\"skip\"]',0)",
                [root.to_string_lossy().as_ref()],
            )
            .unwrap();
        let (found, indexed, _) = run(&state, "root", &root, "[\"skip\"]", "").unwrap();
        assert_eq!((found, indexed), (0, 0));
    }

    fn test_state(root: &Path) -> (tempfile::TempDir, AppState) {
        let temp = tempfile::tempdir().unwrap();
        let state = AppState::open(temp.path().join("data"), None).unwrap();
        state
            .db
            .lock()
            .unwrap()
            .execute(
                "INSERT INTO roots VALUES('root','root',?1,'[]',0)",
                [root.to_string_lossy().as_ref()],
            )
            .unwrap();
        (temp, state)
    }

    #[test]
    fn scan_state_counters_follow_completed_indexing_work() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("library");
        fs::create_dir(&root).unwrap();
        for name in ["one.zip", "two.zip", "three.zip"] {
            archive(&root.join(name), &[("1.png", [1, 2, 3])]);
        }
        let (_data, state) = test_state(&root);
        let scan_id = "scan";
        state.scans.lock().unwrap().insert(
            scan_id.into(),
            ScanState {
                id: scan_id.into(),
                root_id: "root".into(),
                status: "running".into(),
                phase: "discovering".into(),
                found: 0,
                hashing_completed: 0,
                hashing_total: 0,
                indexed: 0,
                errors: Vec::new(),
                started_at: unix_now(),
                finished_at: None,
            },
        );

        let result = run(&state, "root", &root, "[]", scan_id).unwrap();
        assert_eq!((result.0, result.1), (3, 3));
        {
            let scans = state.scans.lock().unwrap();
            let scan = &scans[scan_id];
            assert_eq!(scan.status, "running");
            assert_eq!(scan.phase, "indexing");
            assert_eq!((scan.found, scan.indexed), (3, 3));
            assert_eq!((scan.hashing_completed, scan.hashing_total), (3, 3));
        }
    }

    #[test]
    fn corrupt_version_replacement_preserves_healthy_sibling_and_clears_on_recovery() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("library");
        fs::create_dir(&root).unwrap();
        let a = root.join("a.zip");
        let b = root.join("b.zip");
        archive(&a, &[("a.png", [1, 2, 3])]);
        archive(&b, &[("b1.png", [4, 5, 6]), ("b2.png", [7, 8, 9])]);
        let (_data, state) = test_state(&root);
        run(&state, "root", &root, "[]", "").unwrap();
        let (book_a, version_a, version_b, cover_a): (String, String, String, String) = {
            let conn = state.db.lock().unwrap();
            let book_a: String = conn
                .query_row(
                    "SELECT book_id FROM versions WHERE relative_path='a.zip'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            let version_a: String = conn
                .query_row(
                    "SELECT id FROM versions WHERE relative_path='a.zip'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            let version_b: String = conn
                .query_row(
                    "SELECT id FROM versions WHERE relative_path='b.zip'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            let cover_a: String = conn
                .query_row(
                    "SELECT cover_key FROM versions WHERE id=?1",
                    [&version_a],
                    |r| r.get(0),
                )
                .unwrap();
            conn.execute("UPDATE versions SET book_id=?1,eh_gid='kept',eh_token='token',eh_domain='e-hentai.org' WHERE id=?2", params![book_a, version_b]).unwrap();
            conn.execute("UPDATE books SET custom_title='saved title',note='saved note',open_count=7,last_opened_at=123 WHERE id=?1", [&book_a]).unwrap();
            conn.execute(
                "UPDATE versions SET created_at=(SELECT MAX(created_at)+1 FROM versions) WHERE id=?1",
                [&version_b],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO version_tags VALUES(?1,'tag:kept')",
                [&version_b],
            )
            .unwrap();
            (book_a, version_a, version_b, cover_a)
        };
        let repair = root.join("repair.zip");
        archive(
            &repair,
            &[
                ("b3.png", [10, 11, 12]),
                ("b4.png", [13, 14, 15]),
                ("b5.png", [16, 17, 18]),
            ],
        );
        let repair_bytes = fs::read(&repair).unwrap();
        fs::remove_file(&repair).unwrap();
        fs::write(&b, vec![0; repair_bytes.len()]).unwrap();
        let (_, _, errors) = run(&state, "root", &root, "[]", "").unwrap();
        assert_eq!(errors.len(), 1);
        let corrupt_modified = fs::metadata(&b).unwrap().modified().unwrap();
        let corrupt_mtime = file_mtime(&fs::metadata(&b).unwrap());
        let conn = state.db.lock().unwrap();
        let (a_pages, a_cover, a_error): (i64, String, Option<String>) = conn
            .query_row(
                "SELECT page_count,cover_key,index_error FROM versions WHERE id=?1",
                [&version_a],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(a_pages, 1);
        assert_eq!(a_cover, cover_a);
        assert_eq!(a_error, None);
        let (b_pages, b_cover, b_error, gid, tag_count): (i64, Option<String>, Option<String>, String, i64) = conn.query_row(
            "SELECT page_count,cover_key,index_error,eh_gid,(SELECT count(*) FROM version_tags WHERE version_id=versions.id) FROM versions WHERE id=?1",
            [&version_b],
            |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?)),
        ).unwrap();
        assert_eq!((b_pages, b_cover), (0, None));
        assert!(b_error.is_some());
        assert_eq!((gid.as_str(), tag_count), ("kept", 1));
        let (summary_error, summary_pages, summary_cover): (Option<String>, i64, String) = conn
            .query_row(
                "SELECT index_error,page_count,cover_key FROM entries WHERE id=?1",
                [&book_a],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(summary_error, b_error);
        assert_eq!(
            (summary_pages, summary_cover.as_str()),
            (1, cover_a.as_str())
        );
        drop(conn);
        fs::write(&b, &repair_bytes).unwrap();
        fs::File::options()
            .write(true)
            .open(&b)
            .unwrap()
            .set_times(fs::FileTimes::new().set_modified(corrupt_modified))
            .unwrap();
        assert_eq!(fs::metadata(&b).unwrap().len(), repair_bytes.len() as u64);
        assert_eq!(file_mtime(&fs::metadata(&b).unwrap()), corrupt_mtime);
        SHA256_FILE_CALLS.with(|calls| calls.set(0));
        run(&state, "root", &root, "[]", "").unwrap();
        SHA256_FILE_CALLS.with(|calls| assert_eq!(calls.get(), 1));
        fs::rename(&b, root.join("b-renamed.zip")).unwrap();
        run(&state, "root", &root, "[]", "").unwrap();
        let conn = state.db.lock().unwrap();
        assert_eq!(
            conn.query_row(
                "SELECT index_error FROM versions WHERE id=?1",
                [&version_b],
                |r| r.get::<_, Option<String>>(0)
            )
            .unwrap(),
            None
        );
        assert_eq!(
            conn.query_row(
                "SELECT index_error FROM entries WHERE id=?1",
                [&book_a],
                |r| r.get::<_, Option<String>>(0)
            )
            .unwrap(),
            None
        );
        assert_eq!(
            conn.query_row(
                "SELECT page_count FROM versions WHERE id=?1",
                [&version_b],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            3
        );
        let (book_id, relative, file_sha256, title, note, opens, last_opened): (
            String,
            String,
            String,
            String,
            String,
            i64,
            i64,
        ) = conn.query_row(
            "SELECT v.book_id,v.relative_path,v.file_sha256,b.custom_title,b.note,b.open_count,b.last_opened_at FROM versions v JOIN books b ON b.id=v.book_id WHERE v.id=?1",
            [&version_b],
            |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?,r.get(6)?)),
        ).unwrap();
        assert_eq!(
            (
                book_id.as_str(),
                relative.as_str(),
                title.as_str(),
                note.as_str(),
                opens,
                last_opened
            ),
            (
                book_a.as_str(),
                "b-renamed.zip",
                "saved title",
                "saved note",
                7,
                123
            )
        );
        assert_eq!(
            file_sha256,
            sha256_file(&root.join("b-renamed.zip")).unwrap()
        );
        drop(conn);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;

            let renamed = root.join("b-renamed.zip");
            fs::write(
                &renamed,
                vec![0; fs::metadata(&renamed).unwrap().len() as usize + 1],
            )
            .unwrap();
            fs::set_permissions(&renamed, fs::Permissions::from_mode(0o000)).unwrap();
            let (_, _, errors) = run(&state, "root", &root, "[]", "").unwrap();
            assert_eq!(errors.len(), 1);
            fs::set_permissions(&renamed, fs::Permissions::from_mode(0o600)).unwrap();
            let conn = state.db.lock().unwrap();
            let (index_error, file_sha256): (Option<String>, Option<String>) = conn
                .query_row(
                    "SELECT index_error,file_sha256 FROM versions WHERE id=?1",
                    [&version_b],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .unwrap();
            assert!(index_error.is_some());
            assert_eq!(file_sha256, None);
        }
    }

    #[test]
    fn same_root_rename_after_missing_preserves_identity_and_recovers_cover() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("library");
        fs::create_dir(&root).unwrap();
        let old_path = root.join("old.zip");
        archive(&old_path, &[("1.png", [9, 8, 7])]);
        let (_data, state) = test_state(&root);
        run(&state, "root", &root, "[]", "").unwrap();
        let id: String = state
            .db
            .lock()
            .unwrap()
            .query_row("SELECT id FROM entries", [], |row| row.get(0))
            .unwrap();
        fs::remove_file(&old_path).unwrap();
        run(&state, "root", &root, "[]", "").unwrap();
        assert_eq!(
            state
                .db
                .lock()
                .unwrap()
                .query_row("SELECT status FROM entries WHERE id=?1", [&id], |row| {
                    row.get::<_, String>(0)
                })
                .unwrap(),
            "missing"
        );
        let new_path = root.join("renamed.zip");
        archive(&new_path, &[("1.png", [9, 8, 7])]);
        run(&state, "root", &root, "[]", "").unwrap();
        let (new_id, path, title, status, cover): (String, String, String, String, String) = state
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT id,relative_path,title,status,cover_key FROM entries",
                [],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                    ))
                },
            )
            .unwrap();
        assert_eq!(new_id, id);
        assert_eq!(path, "renamed.zip");
        assert_eq!(title, "renamed");
        assert_eq!(status, "active");
        assert!(state.covers_dir.join(cover).is_file());
    }

    #[test]
    fn ambiguous_identical_copies_do_not_steal_missing_identity() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("library");
        fs::create_dir(&root).unwrap();
        let old_path = root.join("old.zip");
        archive(&old_path, &[("1.png", [4, 5, 6])]);
        let (_data, state) = test_state(&root);
        run(&state, "root", &root, "[]", "").unwrap();
        let old_id: String = state
            .db
            .lock()
            .unwrap()
            .query_row("SELECT id FROM entries", [], |row| row.get(0))
            .unwrap();
        fs::remove_file(old_path).unwrap();
        run(&state, "root", &root, "[]", "").unwrap();
        archive(&root.join("copy-a.zip"), &[("1.png", [4, 5, 6])]);
        archive(&root.join("copy-b.zip"), &[("1.png", [4, 5, 6])]);
        run(&state, "root", &root, "[]", "").unwrap();
        let conn = state.db.lock().unwrap();
        assert_eq!(
            conn.query_row("SELECT status FROM entries WHERE id=?1", [&old_id], |row| {
                row.get::<_, String>(0)
            })
            .unwrap(),
            "missing"
        );
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM entries WHERE status='active'",
                [],
                |row| row.get::<_, i64>(0)
            )
            .unwrap(),
            2
        );
        assert_eq!(
            conn.query_row("SELECT count(DISTINCT id) FROM entries", [], |row| row
                .get::<_, i64>(0))
                .unwrap(),
            3
        );
    }

    #[test]
    fn excluded_existing_original_does_not_transfer_its_identity_to_a_copy() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("library");
        fs::create_dir_all(root.join("hidden")).unwrap();
        let original = root.join("hidden/original.zip");
        archive(&original, &[("1.png", [4, 5, 6])]);
        let (_data, state) = test_state(&root);
        run(&state, "root", &root, "[]", "").unwrap();
        let original_id: String = state
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT id FROM entries WHERE relative_path='hidden/original.zip'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        state
            .db
            .lock()
            .unwrap()
            .execute(
                "UPDATE books SET custom_title='Original edit' WHERE id=?1",
                [&original_id],
            )
            .unwrap();
        fs::copy(&original, root.join("copy.zip")).unwrap();

        run(&state, "root", &root, r#"["hidden"]"#, "").unwrap();

        let conn = state.db.lock().unwrap();
        let (path, status, custom_title): (String, String, Option<String>) = conn
            .query_row(
                "SELECT relative_path,status,custom_title FROM entries WHERE id=?1",
                [&original_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(path, "hidden/original.zip");
        assert_eq!(status, "missing");
        assert_eq!(custom_title.as_deref(), Some("Original edit"));
        let (copy_id, copy_title): (String, Option<String>) = conn
            .query_row(
                "SELECT id,custom_title FROM entries WHERE relative_path='copy.zip'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_ne!(copy_id, original_id);
        assert_eq!(copy_title, None);
    }

    #[test]
    fn another_present_file_with_same_fingerprint_blocks_identity_transfer() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("library");
        fs::create_dir(&root).unwrap();
        let original = root.join("original.zip");
        archive(&original, &[("1.png", [4, 5, 6])]);
        let (_data, state) = test_state(&root);
        run(&state, "root", &root, "[]", "").unwrap();
        let original_id: String = state
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT id FROM entries WHERE relative_path='original.zip'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        state
            .db
            .lock()
            .unwrap()
            .execute(
                "UPDATE books SET custom_title='Original edit' WHERE id=?1",
                [&original_id],
            )
            .unwrap();
        fs::copy(&original, root.join("third.zip")).unwrap();
        run(&state, "root", &root, "[]", "").unwrap();
        let third_id: String = state
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT id FROM entries WHERE relative_path='third.zip'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        fs::remove_file(&original).unwrap();
        run(&state, "root", &root, "[]", "").unwrap();
        fs::copy(root.join("third.zip"), root.join("new-copy.zip")).unwrap();

        run(&state, "root", &root, "[]", "").unwrap();

        let conn = state.db.lock().unwrap();
        let (path, status, custom_title): (String, String, Option<String>) = conn
            .query_row(
                "SELECT relative_path,status,custom_title FROM entries WHERE id=?1",
                [&original_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(path, "original.zip");
        assert_eq!(status, "missing");
        assert_eq!(custom_title.as_deref(), Some("Original edit"));
        let (new_id, new_title): (String, Option<String>) = conn
            .query_row(
                "SELECT id,custom_title FROM entries WHERE relative_path='new-copy.zip'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_ne!(new_id, original_id);
        assert_ne!(new_id, third_id);
        assert_eq!(new_title, None);
        assert_eq!(
            conn.query_row("SELECT count(*) FROM entries", [], |row| row
                .get::<_, i64>(0))
                .unwrap(),
            3
        );
    }

    #[test]
    fn excluded_indexed_copy_counts_as_ambiguity_but_never_as_source() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("library");
        fs::create_dir_all(root.join("hidden")).unwrap();
        let source = root.join("source.zip");
        let excluded = root.join("hidden/third.zip");
        archive(&source, &[("1.png", [8, 3, 2])]);
        fs::copy(&source, &excluded).unwrap();
        let (_data, state) = test_state(&root);
        run(&state, "root", &root, "[]", "").unwrap();
        let source_id: String = state
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT id FROM entries WHERE relative_path='source.zip'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let excluded_id: String = state
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT id FROM entries WHERE relative_path='hidden/third.zip'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        state
            .db
            .lock()
            .unwrap()
            .execute(
                "UPDATE books SET custom_title='Source edit' WHERE id=?1",
                [&source_id],
            )
            .unwrap();
        fs::remove_file(&source).unwrap();
        fs::copy(&excluded, root.join("copy.zip")).unwrap();

        run(&state, "root", &root, r#"["hidden"]"#, "").unwrap();

        let conn = state.db.lock().unwrap();
        let (source_path, source_status, source_edit): (String, String, Option<String>) = conn
            .query_row(
                "SELECT relative_path,status,custom_title FROM entries WHERE id=?1",
                [&source_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(source_path, "source.zip");
        assert_eq!(source_status, "missing");
        assert_eq!(source_edit.as_deref(), Some("Source edit"));
        assert_eq!(
            conn.query_row(
                "SELECT relative_path FROM entries WHERE id=?1",
                [&excluded_id],
                |row| row.get::<_, String>(0),
            )
            .unwrap(),
            "hidden/third.zip"
        );
        let copy_id: String = conn
            .query_row(
                "SELECT id FROM entries WHERE relative_path='copy.zip'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_ne!(copy_id, source_id);
        assert_ne!(copy_id, excluded_id);
    }

    #[test]
    fn partial_walk_does_not_transfer_identity_past_a_blocked_matching_copy() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("library");
        fs::create_dir_all(root.join("blocked")).unwrap();
        let source = root.join("source.zip");
        let blocked = root.join("blocked/third.zip");
        archive(&source, &[("1.png", [8, 3, 2])]);
        fs::copy(&source, &blocked).unwrap();
        let (_data, state) = test_state(&root);
        run(&state, "root", &root, "[]", "").unwrap();
        let source_id: String = state
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT id FROM entries WHERE relative_path='source.zip'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let blocked_id: String = state
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT id FROM entries WHERE relative_path='blocked/third.zip'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        state
            .db
            .lock()
            .unwrap()
            .execute(
                "UPDATE books SET custom_title='Source edit' WHERE id=?1",
                [&source_id],
            )
            .unwrap();
        fs::remove_file(&source).unwrap();
        fs::copy(&blocked, root.join("copy.zip")).unwrap();

        process_archives(
            &state,
            "root",
            &root,
            vec![root.join("copy.zip")],
            vec!["blocked".into()],
            &HashSet::from(["blocked".to_string()]),
            vec!["path could not be traversed".into()],
            "",
        )
        .unwrap();

        let conn = state.db.lock().unwrap();
        assert_eq!(
            conn.query_row(
                "SELECT relative_path FROM entries WHERE id=?1",
                [&source_id],
                |row| row.get::<_, String>(0),
            )
            .unwrap(),
            "source.zip"
        );
        assert_eq!(
            conn.query_row(
                "SELECT status FROM entries WHERE id=?1",
                [&source_id],
                |row| row.get::<_, String>(0),
            )
            .unwrap(),
            "missing"
        );
        assert_eq!(
            conn.query_row(
                "SELECT relative_path FROM entries WHERE id=?1",
                [&blocked_id],
                |row| row.get::<_, String>(0),
            )
            .unwrap(),
            "blocked/third.zip"
        );
        let copy_id: String = conn
            .query_row(
                "SELECT id FROM entries WHERE relative_path='copy.zip'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_ne!(copy_id, source_id);
        assert_ne!(copy_id, blocked_id);
        assert_eq!(
            conn.query_row(
                "SELECT custom_title FROM books WHERE id=?1",
                [&copy_id],
                |row| row.get::<_, Option<String>>(0),
            )
            .unwrap(),
            None
        );
    }

    #[test]
    fn adding_a_copy_keeps_both_paths_as_separate_versions() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("library");
        fs::create_dir(&root).unwrap();
        archive(&root.join("one.zip"), &[("1.png", [1, 7, 3])]);
        let (_data, state) = test_state(&root);
        run(&state, "root", &root, "[]", "").unwrap();
        archive(&root.join("two.zip"), &[("1.png", [1, 7, 3])]);
        run(&state, "root", &root, "[]", "").unwrap();
        let conn = state.db.lock().unwrap();
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM entries WHERE status='active'",
                [],
                |row| row.get::<_, i64>(0)
            )
            .unwrap(),
            2
        );
        assert_eq!(
            conn.query_row("SELECT count(DISTINCT id) FROM entries", [], |row| row
                .get::<_, i64>(0))
                .unwrap(),
            2
        );
    }

    #[test]
    fn backfilling_old_hash_does_not_reextract_an_intact_cover() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("library");
        fs::create_dir(&root).unwrap();
        archive(&root.join("book.zip"), &[("1.png", [2, 3, 4])]);
        let (_data, state) = test_state(&root);
        run(&state, "root", &root, "[]", "").unwrap();
        let cover_before: String = state
            .db
            .lock()
            .unwrap()
            .query_row("SELECT cover_key FROM entries", [], |row| row.get(0))
            .unwrap();
        state
            .db
            .lock()
            .unwrap()
            .execute(
                "UPDATE versions SET file_sha256=NULL WHERE root_id='root'",
                [],
            )
            .unwrap();
        let (found, indexed, errors) = run(&state, "root", &root, "[]", "").unwrap();
        assert_eq!((found, indexed), (1, 0));
        assert!(errors.is_empty());
        let (cover_after, hash): (String, String) = state
            .db
            .lock()
            .unwrap()
            .query_row("SELECT cover_key,file_sha256 FROM entries", [], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .unwrap();
        assert_eq!(cover_after, cover_before);
        assert_eq!(hash, sha256_file(&root.join("book.zip")).unwrap());
    }

    #[test]
    fn unchanged_file_with_legacy_cover_hash_version_is_reextracted() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("library");
        fs::create_dir(&root).unwrap();
        archive(&root.join("book.zip"), &[("1.png", [2, 3, 4])]);
        let (_data, state) = test_state(&root);
        run(&state, "root", &root, "[]", "").unwrap();
        state
            .db
            .lock()
            .unwrap()
            .execute(
                "UPDATE versions SET cover_hash_version=0 WHERE root_id='root'",
                [],
            )
            .unwrap();

        let (_, indexed, errors) = run(&state, "root", &root, "[]", "").unwrap();

        assert_eq!(indexed, 1);
        assert!(errors.is_empty());
        assert_eq!(
            state
                .db
                .lock()
                .unwrap()
                .query_row(
                    "SELECT cover_hash_version FROM entries LIMIT 1",
                    [],
                    |row| row.get::<_, i64>(0),
                )
                .unwrap(),
            1
        );
    }

    #[test]
    fn unchanged_rescan_uses_cached_fingerprint_without_opening_zip_for_hashing() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("library");
        fs::create_dir(&root).unwrap();
        archive(&root.join("book.zip"), &[("1.png", [2, 3, 4])]);
        let (_data, state) = test_state(&root);
        run(&state, "root", &root, "[]", "").unwrap();
        let updated_before: i64 = state
            .db
            .lock()
            .unwrap()
            .query_row("SELECT updated_at FROM entries", [], |row| row.get(0))
            .unwrap();
        SHA256_FILE_CALLS.with(|calls| calls.set(0));

        let (found, indexed, errors) = run(&state, "root", &root, "[]", "").unwrap();

        assert_eq!((found, indexed), (1, 0));
        assert!(errors.is_empty());
        SHA256_FILE_CALLS.with(|calls| assert_eq!(calls.get(), 0));
        assert_eq!(
            state
                .db
                .lock()
                .unwrap()
                .query_row("SELECT updated_at FROM entries", [], |row| row
                    .get::<_, i64>(0))
                .unwrap(),
            updated_before
        );
    }

    #[test]
    fn unseen_rows_under_blocked_subdirectories_are_not_rename_sources() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("library");
        fs::create_dir_all(root.join("restricted")).unwrap();
        archive(&root.join("restricted/old.zip"), &[("1.png", [7, 7, 7])]);
        let (_data, state) = test_state(&root);
        run(&state, "root", &root, "[]", "").unwrap();
        let old_id: String = state
            .db
            .lock()
            .unwrap()
            .query_row("SELECT id FROM entries", [], |row| row.get(0))
            .unwrap();
        archive(&root.join("new.zip"), &[("1.png", [7, 7, 7])]);
        process_archives(
            &state,
            "root",
            &root,
            vec![root.join("new.zip")],
            vec!["restricted".into()],
            &HashSet::new(),
            Vec::new(),
            "",
        )
        .unwrap();
        let conn = state.db.lock().unwrap();
        assert_eq!(
            conn.query_row(
                "SELECT relative_path FROM entries WHERE id=?1",
                [&old_id],
                |row| row.get::<_, String>(0)
            )
            .unwrap(),
            "restricted/old.zip"
        );
        assert_eq!(
            conn.query_row("SELECT status FROM entries WHERE id=?1", [&old_id], |row| {
                row.get::<_, String>(0)
            })
            .unwrap(),
            "active"
        );
        assert_eq!(
            conn.query_row("SELECT count(*) FROM entries", [], |row| row
                .get::<_, i64>(0))
                .unwrap(),
            2
        );
    }

    #[cfg(unix)]
    #[test]
    fn unrepresentable_local_name_is_reported_without_stopping_or_marking_missing() {
        use std::os::unix::ffi::OsStringExt;

        let temp = tempfile::tempdir().unwrap();
        let data = temp.path().join("data");
        let root = temp.path().join("library");
        fs::create_dir(&root).unwrap();
        let invalid_name = std::ffi::OsString::from_vec(b"legacy-\xff.zip".to_vec());
        let invalid_path = root.join(invalid_name);
        let valid_path = root.join("valid.zip");
        archive(&valid_path, &[("1.png", [1, 2, 3])]);

        let state = AppState::open(data, Some("secret".into())).unwrap();
        {
            let conn = state.db.lock().unwrap();
            conn.execute(
                "INSERT INTO roots VALUES('root','root',?1,'[]',0)",
                [root.to_string_lossy().as_ref()],
            )
            .unwrap();
            insert_book_and_version(&conn, "legacy", "root", "legacy-�.zip", "active", "legacy")
                .unwrap();
            insert_book_and_version(&conn, "gone", "root", "gone.zip", "active", "gone").unwrap();
        }

        let (found, indexed, errors) = process_archives(
            &state,
            "root",
            &root,
            vec![invalid_path, valid_path],
            Vec::new(),
            &HashSet::new(),
            Vec::new(),
            "",
        )
        .unwrap();
        assert_eq!(found, 2);
        assert_eq!(indexed, 1);
        assert_eq!(errors.len(), 1);
        assert!(errors[0].contains("cannot be represented"));

        let conn = state.db.lock().unwrap();
        assert_eq!(
            conn.query_row("SELECT status FROM entries WHERE id='legacy'", [], |row| {
                row.get::<_, String>(0)
            },)
                .unwrap(),
            "missing"
        );
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM entries WHERE relative_path='valid.zip'",
                [],
                |row| row.get::<_, i64>(0),
            )
            .unwrap(),
            1
        );
        assert_eq!(
            conn.query_row("SELECT status FROM entries WHERE id='gone'", [], |row| {
                row.get::<_, String>(0)
            })
            .unwrap(),
            "missing"
        );
    }

    #[test]
    fn partial_walk_indexes_readable_archives_and_preserves_blocked_history() {
        let temp = tempfile::tempdir().unwrap();
        let data = temp.path().join("data");
        let root = temp.path().join("library");
        fs::create_dir_all(root.join("locked")).unwrap();
        let readable = root.join("readable.zip");
        archive(&readable, &[("1.png", [1, 2, 3])]);

        let state = AppState::open(data, Some("secret".into())).unwrap();
        {
            let conn = state.db.lock().unwrap();
            conn.execute(
                "INSERT INTO roots VALUES('root','root',?1,'[]',0)",
                [root.to_string_lossy().as_ref()],
            )
            .unwrap();
            insert_book_and_version(&conn, "gone", "root", "gone.zip", "active", "gone").unwrap();
            insert_book_and_version(&conn, "blocked", "root", "locked/old.zip", "active", "old")
                .unwrap();
        }

        let (found, indexed, errors) = process_archives(
            &state,
            "root",
            &root,
            vec![readable],
            vec!["locked".into()],
            &HashSet::new(),
            vec!["path could not be traversed".into()],
            "",
        )
        .unwrap();
        assert_eq!((found, indexed), (1, 1));
        assert_eq!(errors.len(), 1);

        let conn = state.db.lock().unwrap();
        assert_eq!(
            conn.query_row("SELECT status FROM entries WHERE id='gone'", [], |row| {
                row.get::<_, String>(0)
            })
            .unwrap(),
            "missing"
        );
        assert_eq!(
            conn.query_row("SELECT status FROM entries WHERE id='blocked'", [], |row| {
                row.get::<_, String>(0)
            })
            .unwrap(),
            "active"
        );
    }
}
