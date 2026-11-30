use super::*;
use crate::{api::eh::wait_after_batch_book, app::AppState};
use axum::{
    body::Body,
    http::{Request, header},
};
use image::{ImageBuffer, Rgb};
use std::{fs, io::Write, sync::Arc};
use tower::ServiceExt;
use zip::{ZipWriter, write::SimpleFileOptions};

fn make_archive(path: &std::path::Path) {
    make_archive_with_width(path, 2);
}

fn make_archive_with_width(path: &std::path::Path, width: u32) {
    make_archive_with_pages(path, width, 1);
}

fn make_archive_with_pages(path: &std::path::Path, width: u32, pages: usize) {
    let file = fs::File::create(path).unwrap();
    let mut archive = ZipWriter::new(file);
    let image =
        image::DynamicImage::ImageRgb8(ImageBuffer::from_pixel(width, width, Rgb([20, 40, 60])));
    let mut bytes = Vec::new();
    image
        .write_to(
            &mut std::io::Cursor::new(&mut bytes),
            image::ImageFormat::Png,
        )
        .unwrap();
    for page in 0..pages {
        archive
            .start_file(format!("page-{page:02}.png"), SimpleFileOptions::default())
            .unwrap();
        archive.write_all(&bytes).unwrap();
    }
    archive.finish().unwrap();
}

async fn wait_for_scan(state: &Arc<AppState>, scan_id: &str) {
    for _ in 0..1500 {
        if state
            .scans
            .lock()
            .unwrap()
            .get(scan_id)
            .is_some_and(|scan| scan.status != "running")
        {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    panic!("scan did not finish");
}

#[tokio::test]
async fn batch_interval_starts_after_the_delayed_book_finishes() {
    let response_started = std::time::Instant::now();
    tokio::time::sleep(std::time::Duration::from_millis(120)).await;
    let completed = std::time::Instant::now();
    assert!(completed.duration_since(response_started) >= std::time::Duration::from_millis(100));
    wait_after_batch_book(std::time::Duration::from_millis(90), true).await;
    let next_book_started = std::time::Instant::now();
    assert!(next_book_started.duration_since(completed) >= std::time::Duration::from_millis(80));
    let completed_last = std::time::Instant::now();
    wait_after_batch_book(std::time::Duration::from_millis(90), false).await;
    assert!(
        std::time::Instant::now().duration_since(completed_last)
            < std::time::Duration::from_millis(40)
    );
}

#[tokio::test]
async fn cancelled_cover_request_keeps_its_version_locked_until_generation_finishes() {
    let temp = tempfile::tempdir().unwrap();
    let data = temp.path().join("data");
    let root = temp.path().join("library");
    fs::create_dir(&root).unwrap();
    let source = root.join("book.zip");
    make_archive(&source);
    let state = Arc::new(AppState::open(data, Some("secret".into())).unwrap());
    state
        .db
        .lock()
        .unwrap()
        .execute(
            "INSERT INTO roots VALUES('root','Library',?1,'[]',1)",
            [root.to_string_lossy().as_ref()],
        )
        .unwrap();
    let initial = crate::scanner::start(state.clone(), "root".into()).unwrap();
    wait_for_scan(&state, &initial.id).await;
    let (entry_id, old_key): (String, String) = state
        .db
        .lock()
        .unwrap()
        .query_row("SELECT id,cover_key FROM entries", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .unwrap();
    fs::remove_file(state.covers_dir.join(&old_key)).unwrap();

    let (started, started_rx) = std::sync::mpsc::channel();
    let (resume, resume_rx) = std::sync::mpsc::channel();
    *state.cover_generation_test_hook.lock().unwrap() = Some(crate::app::CoverGenerationTestHook {
        started,
        resume: resume_rx,
    });
    let app = router(state.clone());
    let requested_key = old_key.clone();
    let request = tokio::spawn(async move {
        app.oneshot(
            Request::builder()
                .uri(format!("/api/covers/{requested_key}"))
                .header(header::AUTHORIZATION, "Bearer secret")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap()
    });
    tokio::task::spawn_blocking(move || {
        started_rx
            .recv_timeout(std::time::Duration::from_secs(5))
            .expect("cover generation should start")
    })
    .await
    .unwrap();

    let cover_lock = state.cover_lock(&entry_id);
    assert!(cover_lock.try_lock().is_err());
    request.abort();
    assert!(request.await.unwrap_err().is_cancelled());
    assert!(cover_lock.try_lock().is_err());

    let original_stamp = fs::metadata(&source)
        .unwrap()
        .modified()
        .unwrap()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs();
    make_archive_with_width(&source, 16);
    fs::OpenOptions::new()
        .write(true)
        .open(&source)
        .unwrap()
        .set_modified(UNIX_EPOCH + std::time::Duration::from_secs(original_stamp + 120))
        .unwrap();
    let replacement_scan = crate::scanner::start(state.clone(), "root".into()).unwrap();
    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        loop {
            let scan = state
                .scans
                .lock()
                .unwrap()
                .get(&replacement_scan.id)
                .cloned()
                .unwrap();
            if scan.found > 0 || scan.status != "running" {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(5)).await;
        }
    })
    .await
    .expect("replacement scan should discover the archive");
    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    let scan_blocked_by_generation = state
        .scans
        .lock()
        .unwrap()
        .get(&replacement_scan.id)
        .is_some_and(|scan| scan.status == "running");

    resume.send(()).unwrap();
    wait_for_scan(&state, &replacement_scan.id).await;

    let new_key: String = state
        .db
        .lock()
        .unwrap()
        .query_row("SELECT cover_key FROM entries", [], |row| row.get(0))
        .unwrap();
    assert!(scan_blocked_by_generation);
    assert_ne!(new_key, old_key);
    assert!(!state.covers_dir.join(old_key).exists());
    assert!(state.covers_dir.join(new_key).is_file());
}
