use super::err;
use crate::app::AppState;
use axum::{
    extract::{Path, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use std::{fs, sync::Arc};
pub(super) async fn get_cover(State(s): State<Arc<AppState>>, Path(key): Path<String>) -> Response {
    if key.contains('/') || key.contains('\\') || key.contains("..") {
        return err(StatusCode::BAD_REQUEST, "invalid cover key");
    }
    let cover_path = s.covers_dir.join(&key);
    match fs::read(&cover_path) {
        Ok(bytes) => ([(header::CONTENT_TYPE, "image/jpeg")], bytes).into_response(),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let version_id = {
                let conn = match s.db.lock() {
                    Ok(conn) => conn,
                    Err(_) => {
                        return err(StatusCode::INTERNAL_SERVER_ERROR, "database lock poisoned");
                    }
                };
                conn.query_row(
                    "SELECT id FROM versions WHERE cover_key=?1 AND status='active'",
                    [&key],
                    |row| row.get::<_, String>(0),
                )
                .ok()
            };
            let Some(version_id) = version_id else {
                return err(StatusCode::NOT_FOUND, "cover not found");
            };
            let cover_lock = s.cover_lock(&version_id);
            let cover_guard = cover_lock.lock_owned().await;
            if let Ok(bytes) = fs::read(&cover_path) {
                return ([(header::CONTENT_TYPE, "image/jpeg")], bytes).into_response();
            }
            let generation_permit = match Arc::clone(&s.cover_generation_gate).acquire_owned().await
            {
                Ok(permit) => permit,
                Err(_) => {
                    return err(
                        StatusCode::INTERNAL_SERVER_ERROR,
                        "cover generation is unavailable",
                    );
                }
            };
            let source = {
                let conn = match s.db.lock() {
                    Ok(conn) => conn,
                    Err(_) => {
                        return err(StatusCode::INTERNAL_SERVER_ERROR, "database lock poisoned");
                    }
                };
                conn.query_row(
                    "SELECT e.id,e.relative_path,e.file_mtime,e.file_size,r.server_path FROM versions e JOIN roots r ON r.id=e.root_id WHERE e.cover_key=?1 AND e.status='active'",
                    [&key],
                    |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, Option<i64>>(2)?, row.get::<_, Option<u64>>(3)?, row.get::<_, String>(4)?)),
                ).ok()
            };
            let Some((entry_id, relative, stamp, size, root)) = source else {
                return err(StatusCode::NOT_FOUND, "cover not found");
            };
            let relative = std::path::PathBuf::from(relative);
            if relative.is_absolute()
                || relative.components().any(|part| {
                    matches!(
                        part,
                        std::path::Component::ParentDir
                            | std::path::Component::RootDir
                            | std::path::Component::Prefix(_)
                    )
                })
            {
                return err(StatusCode::NOT_FOUND, "cover source is unavailable");
            }
            let source_path = match fs::canonicalize(std::path::Path::new(&root).join(relative)) {
                Ok(path) => path,
                Err(_) => return err(StatusCode::NOT_FOUND, "cover source is unavailable"),
            };
            let root_path = match fs::canonicalize(&root) {
                Ok(path) => path,
                Err(_) => return err(StatusCode::NOT_FOUND, "cover source is unavailable"),
            };
            if !source_path.starts_with(root_path) {
                return err(StatusCode::NOT_FOUND, "cover source is unavailable");
            }
            let metadata = match fs::metadata(&source_path) {
                Ok(metadata) => metadata,
                Err(_) => return err(StatusCode::NOT_FOUND, "cover source is unavailable"),
            };
            let modified = metadata
                .modified()
                .unwrap_or(std::time::UNIX_EPOCH)
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs() as i64;
            if Some(metadata.len()) != size || Some(modified) != stamp {
                return err(
                    StatusCode::NOT_FOUND,
                    "cover source has changed; rescan the collection root",
                );
            }
            let covers_dir = s.covers_dir.clone();
            let generated_cover_path = cover_path.clone();
            #[cfg(test)]
            let test_hook = s
                .cover_generation_test_hook
                .lock()
                .expect("cover generation test hook poisoned")
                .take();
            #[cfg(test)]
            let generation_hook = test_hook.map(|hook| (hook.started, hook.resume));
            let generated = tokio::task::spawn_blocking(move || {
                let _cover_guard = cover_guard;
                let _generation_permit = generation_permit;
                #[cfg(test)]
                if let Some((started, resume)) = generation_hook {
                    let _ = started.send(());
                    let _ = resume.recv();
                }
                match crate::cover::extract(
                    &source_path,
                    &covers_dir,
                    &entry_id,
                    stamp.unwrap_or_default(),
                    size.unwrap_or_default(),
                ) {
                    Ok(_) => fs::read(generated_cover_path)
                        .map_err(|error| (StatusCode::INTERNAL_SERVER_ERROR, error.to_string())),
                    Err(_) => Err((
                        StatusCode::NOT_FOUND,
                        "cover could not be regenerated".into(),
                    )),
                }
            })
            .await;
            match generated {
                Ok(Ok(bytes)) => ([(header::CONTENT_TYPE, "image/jpeg")], bytes).into_response(),
                Ok(Err((status, message))) => err(status, message),
                Err(_) => err(StatusCode::NOT_FOUND, "cover could not be regenerated"),
            }
        }
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}
