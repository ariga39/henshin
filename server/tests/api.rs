use axum::{
    Router,
    body::{Body, to_bytes},
    extract::State,
    http::{Method, Request, Response, StatusCode, header},
    routing::any,
};
use henshin_server::{EhClient, api::router, app::AppState};
use image::{ImageBuffer, Rgb};
use rusqlite::params;
use serde_json::{Value, json};
use sha1::Digest;
use std::{
    collections::VecDeque,
    fs,
    io::{Read, Write},
    sync::{Arc, Mutex},
    time::{Duration, UNIX_EPOCH},
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
    sync::mpsc,
};
use tower::ServiceExt;
use zip::{ZipArchive, ZipWriter, write::SimpleFileOptions};
fn first_page_sha1(path: &std::path::Path) -> String {
    let file = fs::File::open(path).unwrap();
    let mut archive = ZipArchive::new(file).unwrap();
    let mut page = archive.by_index(0).unwrap();
    let mut bytes = Vec::new();
    page.read_to_end(&mut bytes).unwrap();
    hex::encode(sha1::Sha1::digest(bytes))
}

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

async fn start_scan(state: &Arc<AppState>, root_id: &str) -> String {
    let (status, scan) = api_with_token(
        router(state.clone()),
        "POST",
        &format!("/api/roots/{root_id}/scan"),
        None,
        &state.token,
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED, "{scan}");
    scan["id"].as_str().unwrap().to_owned()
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
async fn entry_detail_reports_replacement_index_failure_and_clears_after_rescan() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("library");
    fs::create_dir(&root).unwrap();
    let source = root.join("book.zip");
    make_archive_with_pages(&source, 2, 2);
    let state =
        Arc::new(AppState::open(temp.path().join("data"), Some("test-token".into())).unwrap());
    state
        .db
        .lock()
        .unwrap()
        .execute(
            "INSERT INTO roots VALUES('root','Library',?1,'[]',1)",
            [root.to_string_lossy().as_ref()],
        )
        .unwrap();
    let scan = start_scan(&state, "root").await;
    wait_for_scan(&state, &scan).await;
    let book_id: String = state
        .db
        .lock()
        .unwrap()
        .query_row("SELECT id FROM books", [], |r| r.get(0))
        .unwrap();
    fs::write(&source, b"truncated replacement zip").unwrap();
    let scan = start_scan(&state, "root").await;
    wait_for_scan(&state, &scan).await;

    let response = router(state.clone())
        .oneshot(
            Request::builder()
                .uri(format!("/api/entries/{book_id}"))
                .header(header::AUTHORIZATION, "Bearer test-token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let detail: Value = serde_json::from_slice(
        &axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap(),
    )
    .unwrap();
    assert_eq!(detail["status"], "active");
    assert_eq!(detail["pageCount"], 0);
    assert!(detail["coverKey"].is_null());
    assert!(
        detail["indexError"]
            .as_str()
            .is_some_and(|error| !error.is_empty())
    );
    assert_eq!(detail["versions"][0]["relativePath"], "book.zip");
    assert_eq!(detail["versions"][0]["indexError"], detail["indexError"]);
    assert_eq!(detail["versions"][0]["coverSha1"], Value::Null);

    make_archive_with_pages(&source, 3, 3);
    let scan = start_scan(&state, "root").await;
    wait_for_scan(&state, &scan).await;
    let response = router(state.clone())
        .oneshot(
            Request::builder()
                .uri(format!("/api/entries/{book_id}"))
                .header(header::AUTHORIZATION, "Bearer test-token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let detail: Value = serde_json::from_slice(
        &axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap(),
    )
    .unwrap();
    assert_eq!(detail["indexError"], Value::Null);
    assert_eq!(detail["versions"][0]["indexError"], Value::Null);
    assert_eq!(detail["pageCount"], 3);
    assert!(detail["coverKey"].as_str().is_some());
}

struct EhResponseQueue {
    responses: Mutex<VecDeque<String>>,
    requests: mpsc::UnboundedSender<()>,
}

async fn queue_eh_response(
    State(state): State<Arc<EhResponseQueue>>,
    request: Request<Body>,
) -> Response<Body> {
    if request.method() != Method::POST {
        return unexpected_mock_request("expected POST");
    }
    let Some(body) = state.responses.lock().unwrap().pop_front() else {
        return unexpected_mock_request("response queue exhausted");
    };
    state.requests.send(()).unwrap();
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body))
        .unwrap()
}

fn unexpected_mock_request(reason: &'static str) -> Response<Body> {
    Response::builder()
        .status(StatusCode::INTERNAL_SERVER_ERROR)
        .header(header::CONTENT_TYPE, "text/plain")
        .body(Body::from(reason))
        .unwrap()
}

async fn mock_eh(responses: Vec<String>) -> (String, tokio::task::JoinHandle<usize>) {
    let request_count = responses.len();
    let (request_tx, mut request_rx) = mpsc::unbounded_channel();
    let state = Arc::new(EhResponseQueue {
        responses: Mutex::new(responses.into()),
        requests: request_tx,
    });
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let app = Router::new()
        .fallback(any(queue_eh_response))
        .with_state(state);
    tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let requests = tokio::spawn(async move {
        let mut count = 0;
        while count < request_count {
            tokio::time::timeout(Duration::from_secs(1), request_rx.recv())
                .await
                .expect("mock server did not receive its expected requests")
                .expect("mock server dropped the request collector");
            count += 1;
        }
        count
    });
    (format!("http://{address}"), requests)
}

struct AutoLookupState {
    gdata_body: String,
    html_body: String,
    requests: mpsc::UnboundedSender<String>,
    request_count: usize,
    received: std::sync::atomic::AtomicUsize,
    allow_post: bool,
}

async fn auto_lookup_response(
    State(state): State<Arc<AutoLookupState>>,
    request: Request<Body>,
) -> Response<Body> {
    let (parts, body) = request.into_parts();
    let body = to_bytes(body, usize::MAX).await.unwrap();
    let mut captured = format!("{} {}\n", parts.method, parts.uri);
    for (name, value) in &parts.headers {
        captured.push_str(name.as_str());
        captured.push_str(": ");
        captured.push_str(value.to_str().unwrap_or(""));
        captured.push('\n');
    }
    captured.push('\n');
    captured.push_str(&String::from_utf8_lossy(&body));
    let received = state
        .received
        .fetch_add(1, std::sync::atomic::Ordering::SeqCst)
        + 1;
    let expected_method =
        parts.method == Method::GET || (parts.method == Method::POST && state.allow_post);
    if received > state.request_count || !expected_method {
        let _ = state.requests.send(captured);
        return unexpected_mock_request("unexpected request shape or count");
    }
    state.requests.send(captured).unwrap();

    let (content_type, response_body) = if parts.method == Method::POST {
        ("application/json", state.gdata_body.clone())
    } else {
        ("text/html", state.html_body.clone())
    };
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .body(Body::from(response_body))
        .unwrap()
}

async fn mock_auto_lookup(
    gdata_body: String,
    request_count: usize,
) -> (String, tokio::task::JoinHandle<Vec<String>>) {
    mock_auto_lookup_with_html(
        gdata_body,
        "<div class='itg'><a href='https://e-hentai.org/g/9/deadbeef00/'><div class='glink'>Candidate</div></a></div>".into(),
        request_count,
        true,
    )
    .await
}

async fn mock_lookup_response(
    body: &str,
    request_count: usize,
) -> (String, tokio::task::JoinHandle<Vec<String>>) {
    mock_auto_lookup_with_html("{}".into(), body.to_owned(), request_count, false).await
}

async fn mock_auto_lookup_with_html(
    gdata_body: String,
    html_body: String,
    request_count: usize,
    allow_post: bool,
) -> (String, tokio::task::JoinHandle<Vec<String>>) {
    let (request_tx, mut request_rx) = mpsc::unbounded_channel();
    let state = Arc::new(AutoLookupState {
        gdata_body,
        html_body,
        requests: request_tx,
        request_count,
        received: std::sync::atomic::AtomicUsize::new(0),
        allow_post,
    });
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let app = Router::new()
        .fallback(any(auto_lookup_response))
        .with_state(state.clone());
    tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let server = tokio::spawn(async move {
        let mut requests = Vec::with_capacity(request_count);
        while requests.len() < request_count {
            requests.push(
                tokio::time::timeout(Duration::from_secs(1), request_rx.recv())
                    .await
                    .expect("mock lookup did not receive its expected requests")
                    .expect("mock lookup dropped the request collector"),
            );
        }
        requests
    });
    (format!("http://{address}"), server)
}

#[tokio::test]
async fn lookup_fixtures_reject_wrong_methods_and_excess_requests() {
    let client = reqwest::Client::new();
    let (base, requests) = mock_eh(vec!["{}".into()]).await;
    assert_eq!(
        client.get(&base).send().await.unwrap().status(),
        StatusCode::INTERNAL_SERVER_ERROR
    );
    assert_eq!(
        client.post(&base).send().await.unwrap().status(),
        StatusCode::OK
    );
    assert_eq!(
        client.post(&base).send().await.unwrap().status(),
        StatusCode::INTERNAL_SERVER_ERROR
    );
    assert_eq!(requests.await.unwrap(), 1);

    let (base, requests) = mock_lookup_response("<html>No hits</html>", 2).await;
    assert_eq!(
        client.post(&base).send().await.unwrap().status(),
        StatusCode::INTERNAL_SERVER_ERROR
    );
    assert_eq!(
        client.get(&base).send().await.unwrap().status(),
        StatusCode::OK
    );
    assert_eq!(
        client.get(&base).send().await.unwrap().status(),
        StatusCode::INTERNAL_SERVER_ERROR
    );
    let requests = requests.await.unwrap();
    assert_eq!(requests.len(), 2);
    assert!(requests[0].starts_with("POST "));
    assert!(requests[1].starts_with("GET "));
}

#[tokio::test]
async fn lookup_fixture_fails_promptly_when_an_expected_request_is_missing() {
    let (_, mut requests) = mock_lookup_response("<html>No hits</html>", 1).await;
    let result = tokio::time::timeout(Duration::from_secs(2), &mut requests)
        .await
        .expect("request collector should be bounded");
    assert!(result.unwrap_err().is_panic());
}

async fn read_mock_request(stream: &mut tokio::net::TcpStream) -> String {
    let mut request = Vec::new();
    let mut chunk = [0; 2048];
    loop {
        let count = stream.read(&mut chunk).await.unwrap();
        if count == 0 {
            break;
        }
        request.extend_from_slice(&chunk[..count]);
        let Some(end) = request
            .windows(4)
            .position(|window| window == b"\r\n\r\n")
            .map(|position| position + 4)
        else {
            continue;
        };
        let headers = String::from_utf8_lossy(&request[..end]).to_ascii_lowercase();
        let length = headers
            .lines()
            .find_map(|line| {
                line.strip_prefix("content-length: ")
                    .and_then(|value| value.trim().parse::<usize>().ok())
            })
            .unwrap_or(0);
        if request.len() >= end + length {
            break;
        }
    }
    String::from_utf8_lossy(&request).into_owned()
}

async fn post_open(app: Router, body: &str) -> (StatusCode, Value) {
    let response = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/entries/entry/open")
                .header(header::AUTHORIZATION, "Bearer secret")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(body.to_owned()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    let body = serde_json::from_slice(&bytes).unwrap();
    (status, body)
}

async fn api(app: Router, method: &str, uri: &str, body: Option<&str>) -> (StatusCode, Value) {
    api_with_token(app, method, uri, body, "secret").await
}

async fn api_with_token(
    app: Router,
    method: &str,
    uri: &str,
    body: Option<&str>,
    token: &str,
) -> (StatusCode, Value) {
    let mut builder = Request::builder()
        .method(method)
        .uri(uri)
        .header(header::AUTHORIZATION, format!("Bearer {token}"));
    if body.is_some() {
        builder = builder.header(header::CONTENT_TYPE, "application/json");
    }
    let response = app
        .oneshot(
            builder
                .body(Body::from(body.unwrap_or_default().to_owned()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

fn seed_entry(conn: &rusqlite::Connection, id: &str, root: &str, path: &str, title: &str) {
    conn.execute(
        "INSERT INTO books(id,created_at,updated_at) VALUES(?1,0,0)",
        [id],
    )
    .unwrap();
    conn.execute("INSERT INTO versions(id,book_id,root_id,relative_path,status,title,created_at,updated_at) VALUES(?1,?1,?2,?3,'active',?4,0,0)", rusqlite::params![id,root,path,title]).unwrap();
}

#[tokio::test]
async fn batch_tags_use_books_for_representatives_and_preserve_list_results() {
    let temp = tempfile::tempdir().unwrap();
    let state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh_settings.lock().unwrap().prefer_original_title = true;
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(&conn, "book-custom", "root", "custom.zip", "Custom book");
        conn.execute(
            "UPDATE books SET custom_title='Personal title' WHERE id='book-custom'",
            [],
        )
        .unwrap();
        conn.execute(
            "UPDATE versions SET eh_title='EH title',eh_title_jpn='原題' WHERE id='book-custom'",
            [],
        )
        .unwrap();
        conn.execute(
                "INSERT INTO versions(id,book_id,root_id,relative_path,status,title,created_at,updated_at) VALUES('missing-sibling','book-custom','root','old.zip','missing','Old title',0,0)",
                [],
            )
            .unwrap();
        conn.execute(
                "INSERT INTO version_tags(version_id,tag) VALUES('book-custom','artist:historical'),('book-custom','artist:tag'),('missing-sibling','artist:missing-sibling')",
                [],
            )
            .unwrap();
        conn.execute(
                "INSERT INTO book_tags(book_id,tag,origin) VALUES('book-custom','artist:historical','hidden'),('book-custom','series:personal','local')",
                [],
            )
            .unwrap();

        seed_entry(
            &conn,
            "book-preferred",
            "root",
            "preferred.zip",
            "Preferred book",
        );
        conn.execute(
                "UPDATE versions SET eh_title='English title',eh_title_jpn='日本語タイトル' WHERE id='book-preferred'",
                [],
            )
            .unwrap();
        conn.execute(
            "INSERT INTO version_tags(version_id,tag) VALUES('book-preferred','artist:preferred')",
            [],
        )
        .unwrap();
    }

    let app = router(Arc::new(state));
    let (status, page) = api(app.clone(), "GET", "/api/entries?limit=2", None).await;
    assert_eq!(status, StatusCode::OK, "{page}");
    assert_eq!(page["total"], 2);
    assert_eq!(page["entries"].as_array().unwrap().len(), 2);
    let entries = page["entries"].as_array().unwrap();
    let by_id = |id: &str| entries.iter().find(|entry| entry["id"] == id).unwrap();
    let custom = by_id("book-custom");
    assert_eq!(custom["effectiveTitle"], "Personal title");
    assert_eq!(custom["ehDisplayTitle"], "原題");
    assert_eq!(custom["ehTags"], json!(["artist:historical", "artist:tag"]));
    assert_eq!(custom["hiddenTags"], json!(["artist:historical"]));
    assert_eq!(custom["localTags"], json!(["series:personal"]));
    assert_eq!(custom["tags"], json!(["artist:tag", "series:personal"]));
    assert!(
        !custom["ehTags"]
            .as_array()
            .unwrap()
            .iter()
            .any(|tag| tag == "artist:missing-sibling")
    );
    assert_eq!(by_id("book-preferred")["effectiveTitle"], "日本語タイトル");

    let (status, detail) = api(app, "GET", "/api/entries/book-custom", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(detail["effectiveTitle"], "Personal title");
    assert_eq!(detail["ehTags"], custom["ehTags"]);
    assert_eq!(detail["hiddenTags"], custom["hiddenTags"]);
}

#[tokio::test]
async fn batch_waits_after_each_completed_book_even_when_metadata_fails() {
    use tokio::net::TcpListener;
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let mock = tokio::spawn(async move {
        let mut previous_complete = None;
        let mut next_start_delay = None;
        for index in 0..2 {
            let (mut stream, _) = listener.accept().await.unwrap();
            let request_started = std::time::Instant::now();
            if let Some(completed) = previous_complete {
                next_start_delay = Some(request_started.duration_since(completed));
            }
            let mut request = Vec::new();
            let mut chunk = [0; 2048];
            loop {
                let count = stream.read(&mut chunk).await.unwrap();
                if count == 0 {
                    break;
                }
                request.extend_from_slice(&chunk[..count]);
                if let Some(end) = request
                    .windows(4)
                    .position(|window| window == b"\r\n\r\n")
                    .map(|pos| pos + 4)
                {
                    let header = String::from_utf8_lossy(&request[..end]).to_ascii_lowercase();
                    let length = header
                        .lines()
                        .find_map(|line| {
                            line.strip_prefix("content-length: ")
                                .and_then(|v| v.trim().parse::<usize>().ok())
                        })
                        .unwrap_or(0);
                    if request.len() >= end + length {
                        break;
                    }
                }
            }
            let body = if index == 0 {
                r#"{"error":"fictional upstream error"}"#.to_owned()
            } else {
                let raw = String::from_utf8_lossy(&request);
                let body_at = raw.find("\r\n\r\n").unwrap() + 4;
                let input: Value = serde_json::from_str(&raw[body_at..]).unwrap();
                let item = &input["gidlist"][0];
                format!(
                    r#"{{"gmetadata":[{{"gid":{},"token":"{}","title":"Book"}}]}}"#,
                    item[0],
                    item[1].as_str().unwrap()
                )
            };
            if index == 0 {
                tokio::time::sleep(std::time::Duration::from_millis(120)).await;
            }
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(response.as_bytes()).await.unwrap();
            previous_complete = Some(std::time::Instant::now());
        }
        next_start_delay.unwrap()
    });
    let temp = tempfile::tempdir().unwrap();
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &base).unwrap();
    state.eh_settings.lock().unwrap().interval = 1;
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(&conn, "one", "root", "one.zip", "One");
        seed_entry(&conn, "two", "root", "two.zip", "Two");
        conn.execute("UPDATE versions SET eh_gid='1',eh_token='aa',eh_domain='e-hentai.org',eh_bind_source='manual' WHERE book_id='one'", []).unwrap();
        conn.execute("UPDATE versions SET eh_gid='2',eh_token='bb',eh_domain='e-hentai.org',eh_bind_source='auto' WHERE book_id='two'", []).unwrap();
    }
    let state = Arc::new(state);
    let (status, result) = api(
        router(state.clone()),
        "POST",
        "/api/eh/jobs",
        Some(r#"{"kind":"refresh","entryIds":["one","two"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let job_id = result["job"]["id"].as_str().unwrap();
    let job = tokio::time::timeout(std::time::Duration::from_secs(5), async {
        loop {
            let (_, body) = api(router(state.clone()), "GET", "/api/eh/jobs", None).await;
            if body["job"]["status"] != "running" {
                break body["job"].clone();
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(job["id"], job_id);
    assert_eq!(job["status"], "completed");
    assert_eq!(job["processed"], 2);
    assert_eq!(job["results"][0]["kind"], "failed");
    assert_eq!(job["results"][1]["kind"], "refreshed");
    assert!(mock.await.unwrap() >= std::time::Duration::from_millis(900));
}

#[tokio::test]
async fn bind_refresh_and_failed_rebind_keep_personal_overrides_consistent() {
    let temp = tempfile::tempdir().unwrap();
    let (api_base, mock) = mock_eh(vec![
            r#"{"gmetadata":[{"gid":1,"token":"aa","title":"First","title_jpn":"猫","category":"Non-H","tags":["artist:one"]}]}"#.into(),
            r#"{"gmetadata":[{"gid":1,"token":"aa","title":"Updated","title_jpn":"猫の本","category":"Non-H","tags":["artist:two"]}]}"#.into(),
            r#"{"error":"temporarily unavailable"}"#.into(),
            r#"{"gmetadata":[{"gid":2,"error":"gallery unavailable"}]}"#.into(),
        ]).await;
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new("https://e-hentai.org", &api_base).unwrap();
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(&conn, "entry", "root", "book.zip", "Book");
        conn.execute(
            "UPDATE books SET custom_title='Personal title',note='Personal note' WHERE id='entry'",
            [],
        )
        .unwrap();
        conn.execute("INSERT INTO book_tags VALUES('entry','local:keep','local'),('entry','artist:one','hidden')", []).unwrap();
    }
    let state = Arc::new(state);
    let app = router(state.clone());
    let (status, bound) = api(
        app.clone(),
        "POST",
        "/api/entries/entry/eh-bind",
        Some(r#"{"url":"https://e-hentai.org/g/1/aa/"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(bound["ehTitle"], "First");
    assert_eq!(bound["ehTags"], json!(["artist:one", "category:non-h"]));
    assert_eq!(bound["customTitle"], "Personal title");
    assert_eq!(bound["effectiveTitle"], "Personal title");
    assert_eq!(bound["note"], "Personal note");
    assert_eq!(bound["localTags"], json!(["local:keep"]));
    assert_eq!(bound["hiddenTags"], json!(["artist:one"]));

    let (status, refreshed) = api(
        app.clone(),
        "POST",
        "/api/entries/entry/eh-refresh",
        Some("{}"),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(refreshed["ehTitleJpn"], "猫の本");
    assert_eq!(refreshed["effectiveTitle"], "Personal title");
    assert_eq!(refreshed["ehTags"], json!(["artist:two", "category:non-h"]));
    assert_eq!(refreshed["hiddenTags"], json!(["artist:one"]));
    assert_eq!(refreshed["localTags"], json!(["local:keep"]));

    let (_, failed_refresh) = api(
        app.clone(),
        "POST",
        "/api/entries/entry/eh-refresh",
        Some("{}"),
    )
    .await;
    assert_eq!(failed_refresh["ehTitleJpn"], "猫の本");
    assert_eq!(
        failed_refresh["ehTags"],
        json!(["artist:two", "category:non-h"])
    );
    assert_eq!(failed_refresh["ehError"], "temporarily unavailable");

    let (status, rebound) = api(
        app.clone(),
        "POST",
        "/api/entries/entry/eh-bind",
        Some(r#"{"url":"https://e-hentai.org/g/2/bb/"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{rebound:?}");
    assert_eq!(rebound["ehGid"], "2");
    assert_eq!(rebound["effectiveTitle"], "Personal title");
    assert_eq!(rebound["ehTitle"], Value::Null);
    assert_eq!(rebound["ehTitleJpn"], Value::Null);
    assert_eq!(rebound["ehTags"], json!([]));
    assert_eq!(rebound["ehError"], "gallery unavailable");
    assert_eq!(rebound["customTitle"], "Personal title");
    assert_eq!(rebound["note"], "Personal note");
    assert_eq!(rebound["localTags"], json!(["local:keep"]));
    assert_eq!(rebound["hiddenTags"], json!(["artist:one"]));

    let (status, entries) = api(app.clone(), "GET", "/api/entries", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(entries["entries"][0]["effectiveTitle"], "Personal title");
    let (status, detail) = api(app, "GET", "/api/entries/entry", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(detail["effectiveTitle"], "Personal title");
    assert_eq!(detail["versions"][0]["effectiveTitle"], "Personal title");
    assert_eq!(mock.await.unwrap(), 4);
}

#[tokio::test]
async fn unbind_clears_only_one_version_and_auto_lookup_can_bind_it_again() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("library");
    fs::create_dir(&root).unwrap();
    let first_file = root.join("first.zip");
    let second_file = root.join("second.zip");
    fs::write(&first_file, b"first fixture file").unwrap();
    fs::write(&second_file, b"second fixture file").unwrap();
    let (api_base, mock) = mock_auto_lookup(
            r#"{"gmetadata":[{"gid":9,"token":"deadbeef00","title":"Fixture gallery","title_jpn":"Fixture gallery JP","category":"Manga","tags":["artist:fixture"]}]}"#.into(),
            2,
        )
        .await;
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&api_base, &api_base).unwrap();
    {
        let conn = state.db.lock().unwrap();
        conn.execute(
            "INSERT INTO roots VALUES('root','root',?1,'[]',0)",
            [root.to_string_lossy().as_ref()],
        )
        .unwrap();
        conn.execute("INSERT INTO books(id,custom_title,note,open_count,last_opened_at,created_at,updated_at) VALUES('book','Personal title','Personal note',3,30,0,0)", []).unwrap();
        conn.execute("INSERT INTO versions(id,book_id,root_id,relative_path,status,title,page_count,eh_gid,eh_token,eh_domain,eh_bind_source,eh_title,eh_title_jpn,eh_refreshed_at,eh_error,created_at,updated_at) VALUES('first','book','root','first.zip','active','First',1,'1','aaaa','e-hentai.org','manual','Old gallery','古い',20,'old error',0,0)", []).unwrap();
        conn.execute("INSERT INTO versions(id,book_id,root_id,relative_path,status,title,page_count,eh_gid,eh_token,eh_domain,eh_bind_source,eh_title,created_at,updated_at) VALUES('second','book','root','second.zip','active','Second',2,'2','bbbb','exhentai.org','auto','Sibling gallery',0,0)", []).unwrap();
        conn.execute(
            "INSERT INTO version_tags VALUES('first','artist:first'),('second','artist:second')",
            [],
        )
        .unwrap();
        conn.execute("INSERT INTO book_tags VALUES('book','series:personal','local'),('book','artist:hidden','hidden')", []).unwrap();
        conn.execute("INSERT INTO open_events(id,book_id,version_id,opened_at) VALUES('opened-first','book','first',10),('opened-second','book','second',20)", []).unwrap();
    }
    let state = Arc::new(state);
    let app = router(state.clone());
    let (status, _) = api(app.clone(), "DELETE", "/api/versions/first/eh-bind", None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, _) = api(app.clone(), "DELETE", "/api/versions/missing/eh-bind", None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, detail) = api(app.clone(), "GET", "/api/entries/book", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(detail["customTitle"], "Personal title");
    assert_eq!(detail["note"], "Personal note");
    assert_eq!(detail["openCount"], 3);
    assert_eq!(detail["localTags"], json!(["series:personal"]));
    assert_eq!(detail["hiddenTags"], json!(["artist:hidden"]));
    let first = detail["versions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|version| version["versionId"] == "first")
        .unwrap();
    for field in [
        "ehGid",
        "ehToken",
        "ehDomain",
        "ehBindSource",
        "ehTitle",
        "ehTitleJpn",
        "ehRefreshedAt",
        "ehError",
    ] {
        assert_eq!(first[field], Value::Null, "{field}");
    }
    assert_eq!(first["ehTags"], json!([]));
    let second = detail["versions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|version| version["versionId"] == "second")
        .unwrap();
    assert_eq!(second["ehGid"], "2");
    assert_eq!(second["ehTitle"], "Sibling gallery");
    assert_eq!(second["ehTags"], json!(["artist:second"]));
    {
        let conn = state.db.lock().unwrap();
        let history: i64 = conn
            .query_row(
                "SELECT count(*) FROM open_events WHERE book_id='book'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(history, 2);
    }
    assert_eq!(fs::read(&first_file).unwrap(), b"first fixture file");
    assert_eq!(fs::read(&second_file).unwrap(), b"second fixture file");

    let (status, lookup) = api(
        app,
        "POST",
        "/api/versions/first/eh-lookup",
        Some(r#"{"mode":"auto"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(lookup["autoBound"], true);
    assert_eq!(lookup["entry"]["ehGid"], "9");
    assert_eq!(lookup["entry"]["ehTitle"], "Fixture gallery");
    assert_eq!(
        lookup["entry"]["ehTags"],
        json!(["artist:fixture", "category:manga"])
    );
    assert_eq!(mock.await.unwrap().len(), 2);
}

#[tokio::test]
async fn automatic_lookup_falls_through_binds_first_result_and_manual_confirmation_changes_source()
{
    use tokio::net::TcpListener;
    let temp = tempfile::tempdir().unwrap();
    let library = temp.path().join("library");
    let data = temp.path().join("data");
    std::fs::create_dir_all(&library).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let observed = Arc::new(std::sync::Mutex::new(Vec::new()));
    let observed_server = observed.clone();
    tokio::spawn(async move {
        for _ in 0..9 {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut request = Vec::new();
            let mut buf = [0; 2048];
            loop {
                let count = stream.read(&mut buf).await.unwrap();
                if count == 0 {
                    break;
                }
                request.extend_from_slice(&buf[..count]);
                let Some(header_end) = request
                    .windows(4)
                    .position(|window| window == b"\r\n\r\n")
                    .map(|pos| pos + 4)
                else {
                    continue;
                };
                let headers = String::from_utf8_lossy(&request[..header_end]).to_ascii_lowercase();
                let content_length = headers
                    .lines()
                    .find_map(|line| {
                        line.strip_prefix("content-length: ")
                            .and_then(|n| n.trim().parse::<usize>().ok())
                    })
                    .unwrap_or(0);
                if request.len() >= header_end + content_length {
                    break;
                }
            }
            let request_text = String::from_utf8_lossy(&request).into_owned();
            observed_server.lock().unwrap().push(request_text.clone());
            let is_post = request_text.starts_with("POST ");
            let (content_type, body) = if is_post {
                let body_at = request_text.find("\r\n\r\n").unwrap() + 4;
                let payload: Value = serde_json::from_str(&request_text[body_at..]).unwrap();
                let item = &payload["gidlist"][0];
                let gid = item[0].as_u64().unwrap();
                let token = item[1].as_str().unwrap();
                (
                    "application/json",
                    format!(
                        r#"{{"gmetadata":[{{"gid":{gid},"token":"{token}","title":"English {gid}","title_jpn":"日本語 {gid}","category":"Manga","tags":["artist:Test"]}}]}}"#
                    ),
                )
            } else if request_text.contains("gid%3A123") {
                ("text/html", "<a href='https://e-hentai.org/g/999/unrelated/'>unrelated</a><div class='itg'><a href='https://e-hentai.org/g/123/aa/'><div class='glink'>First actual result</div></a><a href='https://e-hentai.org/g/124/bb/'><div class='glink'>Second result</div></a></div>".into())
            } else {
                ("text/html", "<div class='itg'><a href='https://e-hentai.org/g/456/cc/'><div class='glink'>Title result</div></a></div>".into())
            };
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(response.as_bytes()).await.unwrap();
        }
    });

    let mut state = AppState::open(data, Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &base).unwrap();
    {
        let mut settings = state.eh_settings.lock().unwrap();
        settings.use_thumbnails = true;
        settings.search_gid = true;
        settings.interval = 0;
    }
    {
        let conn = state.db.lock().unwrap();
        conn.execute(
            "INSERT INTO roots VALUES('root','root',?1,'[]',0)",
            [library.to_string_lossy().as_ref()],
        )
        .unwrap();
        seed_entry(&conn, "gid", "root", "missing.zip", "[circle] Work [123]");
        seed_entry(&conn, "title", "root", "missing2.zip", "Plain title");
        seed_entry(&conn, "preview", "root", "missing3.zip", "Preview");
    }
    let app = router(Arc::new(state));
    let (status, gid_match) = api(
        app.clone(),
        "POST",
        "/api/entries/gid/eh-lookup",
        Some(r#"{"mode":"auto"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(gid_match["matchedBy"], "gid");
    assert_eq!(gid_match["entry"]["ehGid"], "123");
    assert_eq!(gid_match["entry"]["ehBindSource"], "auto");
    assert_eq!(gid_match["candidates"].as_array().unwrap().len(), 2);
    assert_eq!(gid_match["autoBound"], true);

    let (status, title_match) = api(
        app.clone(),
        "POST",
        "/api/entries/title/eh-lookup",
        Some(r#"{"mode":"auto"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(title_match["matchedBy"], "auto-title");
    assert_eq!(title_match["entry"]["ehGid"], "456");
    assert_eq!(title_match["entry"]["ehBindSource"], "auto");

    let (status, preview) = api(
        app.clone(),
        "POST",
        "/api/entries/preview/eh-lookup",
        Some(r#"{"mode":"auto","autoBind":false}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(preview["candidates"].as_array().unwrap().len(), 1);
    assert_eq!(preview["autoBound"], false);
    assert_eq!(preview["entry"]["ehGid"], Value::Null);

    let (status, manual_same) = api(
        app.clone(),
        "POST",
        "/api/entries/gid/eh-bind",
        Some(r#"{"url":"https://e-hentai.org/g/123/aa/"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(manual_same["ehBindSource"], "manual");
    let (status, manual_pick) = api(
        app.clone(),
        "POST",
        "/api/entries/preview/eh-bind",
        Some(r#"{"url":"https://e-hentai.org/g/456/cc/"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(manual_pick["ehBindSource"], "manual");

    let (status, autos) = api(app.clone(), "GET", "/api/entries?ehBindSource=auto", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(autos["total"], 1);
    assert_eq!(autos["entries"][0]["id"], "title");
    let (status, manuals) = api(app, "GET", "/api/entries?ehBindSource=manual", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(manuals["total"], 2);
    let requests = observed.lock().unwrap();
    assert!(requests.iter().any(|request| request.contains("gid%3A123")));
    assert!(
        requests.iter().all(|request| !request.contains("f_shash")),
        "unavailable covers must fall through to later searches"
    );
    assert_eq!(
        requests
            .iter()
            .filter(|request| request.starts_with("POST "))
            .count(),
        4
    );
}

#[tokio::test]
async fn manual_and_automatic_title_queries_use_their_intended_search_expressions() {
    let metadata = r#"{"gmetadata":[{"gid":9,"token":"deadbeef00","title":"Book","tags":[]}]}"#;
    let (base, mock) = mock_auto_lookup(metadata.into(), 3).await;
    let api_base = format!("{base}/api.php");
    let temp = tempfile::tempdir().unwrap();
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &api_base).unwrap();
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(&conn, "manual", "root", "manual.zip", "Manual filename");
        seed_entry(&conn, "auto", "root", "auto.zip", "A \"Quoted\" Book");
    }
    let app = router(Arc::new(state));
    let (status, manual) = api(
        app.clone(),
        "POST",
        "/api/entries/manual/eh-lookup",
        Some(r#"{"mode":"title","query":"Manual search expression"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (status, auto) = api(
        app,
        "POST",
        "/api/entries/auto/eh-lookup",
        Some(r#"{"mode":"auto"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(manual["candidates"].as_array().unwrap().len(), 1);
    assert_eq!(manual["entry"]["ehGid"], Value::Null);
    assert_eq!(auto["autoBound"], true);
    assert_eq!(auto["entry"]["ehBindSource"], "auto");
    let requests = mock.await.unwrap();
    assert_eq!(requests.len(), 3);
    assert!(requests[0].contains("f_search=Manual+search+expression"));
    assert!(!requests[0].contains("f_search=%22Manual"));
    assert!(requests[1].contains("f_search=%22A+Quoted+Book%22"));
    assert!(!requests[1].contains("%22Quoted%22"));
    assert!(requests[2].starts_with("POST /api.php"));
    assert!(requests[2].contains(r#""gidlist":[[9,"deadbeef00"]]"#));
}

#[tokio::test]
async fn exhentai_without_cookies_fails_before_contacting_upstream() {
    let (base, mut mock) = mock_auto_lookup(r#"{"gmetadata":[]}"#.into(), 1).await;
    let temp = tempfile::tempdir().unwrap();
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &base).unwrap();
    state.eh_settings.lock().unwrap().site = "exhentai.org".into();
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(&conn, "entry", "root", "book.zip", "Book");
    }
    let (status, error) = api(
        router(Arc::new(state)),
        "POST",
        "/api/entries/entry/eh-lookup",
        Some(r#"{"mode":"title","query":"Book"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(
        error["error"],
        "ExHentai credentials are not configured. Configure login cookies before searching."
    );
    assert!(
        tokio::time::timeout(Duration::from_millis(50), &mut mock)
            .await
            .is_err()
    );
    mock.abort();
}

#[tokio::test]
async fn exhentai_auto_refresh_of_an_existing_binding_does_not_require_site_cookies() {
    let metadata =
        r#"{"gmetadata":[{"gid":9,"token":"deadbeef00","title":"Refreshed title","tags":[]}] }"#;
    let (base, mock) = mock_auto_lookup(metadata.into(), 1).await;
    let api_base = format!("{base}/api.php");
    let temp = tempfile::tempdir().unwrap();
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &api_base).unwrap();
    state.eh_settings.lock().unwrap().site = "exhentai.org".into();
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(&conn, "entry", "root", "book.zip", "Book");
        conn.execute(
                "UPDATE versions SET eh_gid='9',eh_token='deadbeef00',eh_domain='exhentai.org',eh_bind_source='manual',eh_title='Old title' WHERE book_id='entry'",
                [],
            )
            .unwrap();
    }
    let (status, refreshed) = api(
        router(Arc::new(state)),
        "POST",
        "/api/entries/entry/eh-lookup",
        Some(r#"{"mode":"auto"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(refreshed["refreshedBinding"], true);
    assert_eq!(refreshed["entry"]["ehTitle"], "Refreshed title");
    assert_eq!(refreshed["entry"]["ehBindSource"], "manual");
    let requests = mock.await.unwrap();
    assert_eq!(requests.len(), 1);
    assert!(requests[0].starts_with("POST /api.php"));
    assert!(requests[0].contains(r#""gidlist":[[9,"deadbeef00"]]"#));
}

#[tokio::test]
async fn automatic_bind_rolls_back_if_old_eh_tags_cannot_be_deleted() {
    let (base, mock) = mock_auto_lookup(r#"{"gmetadata":[]}"#.into(), 1).await;
    let temp = tempfile::tempdir().unwrap();
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &base).unwrap();
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(&conn, "entry", "root", "book.zip", "Book");
        conn.execute("INSERT INTO version_tags VALUES('entry','artist:old')", [])
            .unwrap();
        conn.execute_batch("CREATE TRIGGER refuse_eh_tag_delete BEFORE DELETE ON version_tags WHEN OLD.version_id='entry' BEGIN SELECT RAISE(ABORT,'tag delete blocked'); END;").unwrap();
    }
    let state = Arc::new(state);

    let (status, _) = api(
        router(state.clone()),
        "POST",
        "/api/entries/entry/eh-lookup",
        Some(r#"{"mode":"auto"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
    let request = mock.await.unwrap();
    assert_eq!(request.len(), 1);
    assert!(request[0].starts_with("GET "));
    let conn = state.db.lock().unwrap();
    let (gid, source, old_tag): (Option<String>, Option<String>, String) = conn
            .query_row(
                "SELECT e.eh_gid,e.eh_bind_source,t.tag FROM entries e JOIN entry_tags t ON t.entry_id=e.id WHERE e.id='entry'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
    assert_eq!(gid, None);
    assert_eq!(source, None);
    assert_eq!(old_tag, "artist:old");
}

#[tokio::test]
async fn automatic_bound_refresh_reports_metadata_write_failure() {
    let metadata = r#"{"gmetadata":[{"gid":9,"token":"deadbeef00","title":"New title","title_jpn":"新しい","tags":[]}] }"#;
    let (base, mock) = mock_auto_lookup(metadata.into(), 1).await;
    let temp = tempfile::tempdir().unwrap();
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &base).unwrap();
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(&conn, "entry", "root", "book.zip", "Book");
        conn.execute("UPDATE versions SET eh_gid='9',eh_token='deadbeef00',eh_domain='e-hentai.org',eh_bind_source='manual',eh_title='Old title',eh_title_jpn='旧' WHERE book_id='entry'", []).unwrap();
        conn.execute("INSERT INTO version_tags VALUES('entry','artist:old')", [])
            .unwrap();
        conn.execute_batch("CREATE TRIGGER refuse_eh_title_update BEFORE UPDATE OF eh_title ON versions WHEN OLD.book_id='entry' BEGIN SELECT RAISE(ABORT,'metadata write blocked'); END;").unwrap();
    }
    let state = Arc::new(state);

    let (status, _) = api(
        router(state.clone()),
        "POST",
        "/api/entries/entry/eh-lookup",
        Some(r#"{"mode":"auto"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
    let requests = mock.await.unwrap();
    assert_eq!(requests.len(), 1);
    assert!(requests[0].starts_with("POST "));
    assert!(requests[0].contains(r#""gidlist":[[9,"deadbeef00"]]"#));
    let conn = state.db.lock().unwrap();
    let (title, title_jpn, tag): (Option<String>, Option<String>, String) = conn
            .query_row(
                "SELECT e.eh_title,e.eh_title_jpn,t.tag FROM entries e JOIN entry_tags t ON t.entry_id=e.id WHERE e.id='entry'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
    assert_eq!(title.as_deref(), Some("Old title"));
    assert_eq!(title_jpn.as_deref(), Some("旧"));
    assert_eq!(tag, "artist:old");
}

#[tokio::test]
async fn automatic_bind_keeps_selected_gallery_when_gdata_fails() {
    let body = r#"{"gmetadata":[{"gid":9,"error":"fixture metadata failure"}]}"#;
    let (base, mock) = mock_auto_lookup(body.into(), 2).await;
    let temp = tempfile::tempdir().unwrap();
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &base).unwrap();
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
    let state = Arc::new(state);

    let (status, result) = api(
        router(state.clone()),
        "POST",
        "/api/entries/entry/eh-lookup",
        Some(r#"{"mode":"auto"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(result["autoBound"], true);
    assert_eq!(result["entry"]["ehGid"], "9");
    assert_eq!(result["entry"]["ehBindSource"], "auto");
    assert_eq!(result["entry"]["ehError"], "fixture metadata failure");
    let requests = mock.await.unwrap();
    assert_eq!(requests.len(), 2);
    assert!(requests[0].starts_with("GET "));
    assert!(requests[1].starts_with("POST "));
    assert!(requests[1].contains(r#""gidlist":[[9,"deadbeef00"]]"#));
}

#[tokio::test]
async fn api_requires_the_persisted_bearer_token() {
    let temp = tempfile::tempdir().unwrap();
    let state = Arc::new(AppState::open(temp.path().join("data"), Some("secret".into())).unwrap());
    let app = router(state);
    for authorization in [None, Some("Bearer wrong")] {
        let mut request = Request::builder().uri("/api/health");
        if let Some(value) = authorization {
            request = request.header(header::AUTHORIZATION, value);
        }
        let response = app
            .clone()
            .oneshot(request.body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }
    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/health")
                .header(header::AUTHORIZATION, "Bearer secret")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
}

#[tokio::test]
async fn eh_settings_are_write_only_persisted_separately_and_clearable() {
    let temp = tempfile::tempdir().unwrap();
    let data_dir = temp.path().join("data");
    let state = Arc::new(AppState::open(data_dir.clone(), Some("secret".into())).unwrap());
    let app = router(state);
    let (status, initial) = api(app.clone(), "GET", "/api/settings/eh", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        initial,
        json!({"site":"e-hentai.org","credentialsConfigured":false,"sendCookiesToEHentai":false,"language":"","useThumbnails":false,"searchGid":false,"preferOriginalTitle":false,"additionalTags":false,"includeExpunged":false,"interval":4})
    );

    let (status, saved) = api(app.clone(), "PUT", "/api/settings/eh", Some(
            r#"{"site":"exhentai.org","cookieHeader":"session=synthetic-test-value; pref=fixture"}"#
        )).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        saved,
        json!({"site":"exhentai.org","credentialsConfigured":true,"sendCookiesToEHentai":false,"language":"","useThumbnails":false,"searchGid":false,"preferOriginalTitle":false,"additionalTags":false,"includeExpunged":false,"interval":4})
    );
    assert!(!saved.to_string().contains("synthetic-test-value"));
    let (status, readback) = api(app.clone(), "GET", "/api/settings/eh", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        readback,
        json!({"site":"exhentai.org","credentialsConfigured":true,"sendCookiesToEHentai":false,"language":"","useThumbnails":false,"searchGid":false,"preferOriginalTitle":false,"additionalTags":false,"includeExpunged":false,"interval":4})
    );
    let settings_file = std::fs::read_to_string(data_dir.join("eh-settings.json")).unwrap();
    assert!(settings_file.contains("synthetic-test-value"));
    let database = std::fs::read(data_dir.join("henshin.sqlite")).unwrap();
    assert!(
        !database
            .windows(b"synthetic-test-value".len())
            .any(|w| w == b"synthetic-test-value")
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            std::fs::metadata(data_dir.join("eh-settings.json"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777,
            0o600
        );
    }

    let (status, kept) = api(
        app.clone(),
        "PUT",
        "/api/settings/eh",
        Some(r#"{"site":"e-hentai.org"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        kept,
        json!({"site":"e-hentai.org","credentialsConfigured":true,"sendCookiesToEHentai":false,"language":"","useThumbnails":false,"searchGid":false,"preferOriginalTitle":false,"additionalTags":false,"includeExpunged":false,"interval":4})
    );
    let (status, invalid) = api(
        app.clone(),
        "PUT",
        "/api/settings/eh",
        Some(r#"{"cookieHeader":"session=bad\nvalue"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(!invalid.to_string().contains("bad"));
    let (status, cleared) = api(
        app.clone(),
        "PUT",
        "/api/settings/eh",
        Some(r#"{"clearCredentials":true}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        cleared,
        json!({"site":"e-hentai.org","credentialsConfigured":false,"sendCookiesToEHentai":false,"language":"","useThumbnails":false,"searchGid":false,"preferOriginalTitle":false,"additionalTags":false,"includeExpunged":false,"interval":4})
    );
    let (status, options) = api(app.clone(), "PUT", "/api/settings/eh", Some(r#"{"sendCookiesToEHentai":true,"language":"English","useThumbnails":true,"searchGid":true,"preferOriginalTitle":true,"additionalTags":true,"includeExpunged":true,"interval":0}"#)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(options["sendCookiesToEHentai"], true);
    assert_eq!(options["interval"], 0);
    assert_eq!(options["preferOriginalTitle"], true);
    let (status, _) = api(
        app.clone(),
        "PUT",
        "/api/settings/eh",
        Some(r#"{"interval":21}"#),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _missing) = api(
        app,
        "POST",
        "/api/entries/missing/eh-lookup",
        Some(r#"{"site":"exhentai.org","mode":"title","query":"fictional title"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn missing_cover_is_regenerated_from_unchanged_collection_file() {
    let temp = tempfile::tempdir().unwrap();
    let data = temp.path().join("data");
    let root = temp.path().join("library");
    fs::create_dir(&root).unwrap();
    let source = root.join("book.zip");
    make_archive(&source);
    let source_before = fs::read(&source).unwrap();
    let metadata = fs::metadata(&source).unwrap();
    let stamp = metadata
        .modified()
        .unwrap()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64;
    let size = metadata.len();
    let key = format!("entry-{stamp}-{size}.jpg");
    let state = Arc::new(AppState::open(data, Some("secret".into())).unwrap());
    {
        let conn = state.db.lock().unwrap();
        conn.execute(
            "INSERT INTO roots VALUES('root','Library',?1,'[]',1)",
            [root.to_string_lossy().as_ref()],
        )
        .unwrap();
        seed_entry(&conn, "entry", "root", "book.zip", "book");
        conn.execute(
            "UPDATE versions SET file_size=?1,file_mtime=?2,cover_key=?3 WHERE book_id='entry'",
            rusqlite::params![size, stamp, key],
        )
        .unwrap();
    }
    let response = router(state)
        .oneshot(
            Request::builder()
                .uri(format!("/api/covers/{key}"))
                .header(header::AUTHORIZATION, "Bearer secret")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()[header::CONTENT_TYPE], "image/jpeg");
    let jpeg = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    assert!(jpeg.starts_with(&[0xff, 0xd8]));
    assert_eq!(fs::read(&source).unwrap(), source_before);
}

#[tokio::test]
async fn cover_endpoint_rejects_non_filename_keys() {
    let temp = tempfile::tempdir().unwrap();
    let state = Arc::new(AppState::open(temp.path().join("data"), Some("secret".into())).unwrap());
    let (status, _) = api(router(state), "GET", "/api/covers/..-123-456.jpg", None).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn mtime_only_rescan_refreshes_cover_key_and_key_regenerates_after_cache_clear() {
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

    let initial = start_scan(&state, "root").await;
    wait_for_scan(&state, &initial).await;
    let first_key: String = state
        .db
        .lock()
        .unwrap()
        .query_row(
            "SELECT cover_key FROM entries WHERE id=(SELECT id FROM entries LIMIT 1)",
            [],
            |row| row.get(0),
        )
        .unwrap();
    let original_stamp = fs::metadata(&source)
        .unwrap()
        .modified()
        .unwrap()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs();
    fs::OpenOptions::new()
        .write(true)
        .open(&source)
        .unwrap()
        .set_modified(UNIX_EPOCH + std::time::Duration::from_secs(original_stamp + 120))
        .unwrap();

    let rescanned = start_scan(&state, "root").await;
    wait_for_scan(&state, &rescanned).await;
    let new_key: String = state
        .db
        .lock()
        .unwrap()
        .query_row("SELECT cover_key FROM entries LIMIT 1", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_ne!(new_key, first_key);
    fs::remove_file(state.covers_dir.join(&new_key)).unwrap();

    let response = router(state.clone())
        .oneshot(
            Request::builder()
                .uri(format!("/api/covers/{new_key}"))
                .header(header::AUTHORIZATION, "Bearer secret")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()[header::CONTENT_TYPE], "image/jpeg");
    let jpeg = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    assert!(jpeg.starts_with(&[0xff, 0xd8]));
    assert!(state.covers_dir.join(new_key).is_file());
}

#[tokio::test]
async fn cover_miss_is_served_while_an_unrelated_scan_holds_the_scan_gate() {
    let temp = tempfile::tempdir().unwrap();
    let data = temp.path().join("data");
    let root = temp.path().join("library");
    fs::create_dir(&root).unwrap();
    make_archive(&root.join("book.zip"));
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
    let scan = start_scan(&state, "root").await;
    wait_for_scan(&state, &scan).await;
    let key: String = state
        .db
        .lock()
        .unwrap()
        .query_row("SELECT cover_key FROM entries", [], |row| row.get(0))
        .unwrap();
    fs::remove_file(state.covers_dir.join(&key)).unwrap();

    let scan_permit = state.scan_gate.clone().acquire_owned().await.unwrap();
    let response = tokio::time::timeout(
        std::time::Duration::from_secs(2),
        router(state.clone()).oneshot(
            Request::builder()
                .uri(format!("/api/covers/{key}"))
                .header(header::AUTHORIZATION, "Bearer secret")
                .body(Body::empty())
                .unwrap(),
        ),
    )
    .await
    .expect("cover generation should not wait for the whole scan")
    .unwrap();
    drop(scan_permit);
    assert_eq!(response.status(), StatusCode::OK);
}

#[tokio::test]
async fn overlapping_cover_misses_share_one_version_generation() {
    let temp = tempfile::tempdir().unwrap();
    let data = temp.path().join("data");
    let root = temp.path().join("library");
    fs::create_dir(&root).unwrap();
    make_archive(&root.join("book.zip"));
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
    let scan = start_scan(&state, "root").await;
    wait_for_scan(&state, &scan).await;
    let key: String = state
        .db
        .lock()
        .unwrap()
        .query_row("SELECT cover_key FROM entries", [], |row| row.get(0))
        .unwrap();
    fs::remove_file(state.covers_dir.join(&key)).unwrap();

    let app = router(state.clone());
    let request = || {
        Request::builder()
            .uri(format!("/api/covers/{key}"))
            .header(header::AUTHORIZATION, "Bearer secret")
            .body(Body::empty())
            .unwrap()
    };
    let (first, second) = tokio::join!(app.clone().oneshot(request()), app.oneshot(request()));
    assert_eq!(first.unwrap().status(), StatusCode::OK);
    assert_eq!(second.unwrap().status(), StatusCode::OK);
    assert!(state.covers_dir.join(key).is_file());
}

#[tokio::test]
async fn queued_cover_miss_does_not_restore_same_path_replacement() {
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
    let initial = start_scan(&state, "root").await;
    wait_for_scan(&state, &initial).await;
    let (entry_id, old_key): (String, String) = state
        .db
        .lock()
        .unwrap()
        .query_row("SELECT id,cover_key FROM entries", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .unwrap();
    state
        .db
        .lock()
        .unwrap()
        .execute(
            "UPDATE books SET custom_title='keep this entry' WHERE id=?1",
            [&entry_id],
        )
        .unwrap();
    fs::remove_file(state.covers_dir.join(&old_key)).unwrap();

    let cover_lock = state.cover_lock(&entry_id);
    let permit = cover_lock.clone().lock_owned().await;
    tokio::time::sleep(std::time::Duration::from_millis(50)).await;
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
    tokio::time::sleep(std::time::Duration::from_millis(50)).await;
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
    let replacement_scan = start_scan(&state, "root").await;
    tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    drop(permit);

    let response = request.await.unwrap();
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    wait_for_scan(&state, &replacement_scan).await;
    let (new_id, new_key, title): (String, String, String) = state
        .db
        .lock()
        .unwrap()
        .query_row(
            "SELECT id,cover_key,custom_title FROM entries WHERE relative_path='book.zip'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .unwrap();
    assert_eq!(new_id, entry_id);
    assert_ne!(new_key, old_key);
    assert_eq!(title, "keep this entry");
    assert!(!state.covers_dir.join(&old_key).exists());
    assert!(state.covers_dir.join(new_key).exists());
}

#[tokio::test]
async fn stale_cached_cover_lookup_uses_transient_hash_until_rescan_commits_scan_fields() {
    let temp = tempfile::tempdir().unwrap();
    let data = temp.path().join("data");
    let root = temp.path().join("library");
    fs::create_dir(&root).unwrap();
    let canonical_root = fs::canonicalize(&root).unwrap();
    let source = root.join("book.zip");
    make_archive_with_pages(&source, 2, 1);
    let mut state = AppState::open(data, Some("secret".into())).unwrap();
    let (base, requests) =
        mock_lookup_response("<html><div class='nohits'>No hits found</div></html>", 2).await;
    state.eh = EhClient::new(&base, &base).unwrap();
    state.eh_settings.lock().unwrap().use_thumbnails = true;
    state
        .db
        .lock()
        .unwrap()
        .execute(
            "INSERT INTO roots VALUES('root','Library',?1,'[]',1)",
            [canonical_root.to_string_lossy().as_ref()],
        )
        .unwrap();
    let state = Arc::new(state);
    let scan = start_scan(&state, "root").await;
    wait_for_scan(&state, &scan).await;
    let (entry_id, cached): (String, (i64, u64, i64, String, i64)) = state
        .db
        .lock()
        .unwrap()
        .query_row(
            "SELECT id,page_count,file_size,file_mtime,cover_sha1,cover_hash_version FROM entries",
            [],
            |row| {
                Ok((
                    row.get(0)?,
                    (
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                    ),
                ))
            },
        )
        .unwrap();

    make_archive_with_pages(&source, 16, 2);
    let new_hash = first_page_sha1(&source);
    let new_size = fs::metadata(&source).unwrap().len();
    let (status, lookup) = api(
        router(state.clone()),
        "POST",
        &format!("/api/entries/{entry_id}/eh-lookup"),
        Some(r#"{"mode":"auto"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(lookup["candidates"], json!([]));
    let requests = requests.await.unwrap();
    assert!(
        requests[0].contains(&format!("f_shash={new_hash}")),
        "first lookup request did not use current raw hash {new_hash}: {:?}",
        requests
    );
    assert!(requests[1].contains("f_search=%22book%22"));
    let unchanged = state
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT page_count,file_size,file_mtime,cover_sha1,cover_hash_version FROM entries WHERE id=?1",
                [&entry_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )
            .unwrap();
    assert_eq!(unchanged, cached);

    let rescan = start_scan(&state, "root").await;
    wait_for_scan(&state, &rescan).await;
    let refreshed = state
        .db
        .lock()
        .unwrap()
        .query_row(
            "SELECT page_count,file_size,cover_sha1,cover_hash_version FROM entries WHERE id=?1",
            [&entry_id],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, u64>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, i64>(3)?,
                ))
            },
        )
        .unwrap();
    assert_eq!(refreshed, (2, new_size, new_hash, 1));
}

#[tokio::test]
async fn explicit_cover_preview_uses_cached_hash_only_when_archive_is_unavailable() {
    let temp = tempfile::tempdir().unwrap();
    let data = temp.path().join("data");
    let offline_root = temp.path().join("offline-library");
    let live_root = temp.path().join("live-library");
    let moved_root = temp.path().join("offline-library-moved");
    fs::create_dir(&offline_root).unwrap();
    fs::create_dir(&live_root).unwrap();
    let offline_root = fs::canonicalize(offline_root).unwrap();
    let live_root = fs::canonicalize(live_root).unwrap();
    let changed_archive = live_root.join("book.zip");
    make_archive_with_width(&changed_archive, 16);
    let current_hash = first_page_sha1(&changed_archive);
    let cached_hash = "a".repeat(40);

    let (base, requests) = mock_lookup_response("<div class='itg'>No hits found</div>", 2).await;

    let mut state = AppState::open(data, Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &base).unwrap();
    {
        let conn = state.db.lock().unwrap();
        conn.execute(
            "INSERT INTO roots VALUES('offline','Offline',?1,'[]',0),('live','Live',?2,'[]',0)",
            params![offline_root.to_string_lossy(), live_root.to_string_lossy()],
        )
        .unwrap();
        seed_entry(&conn, "offline-entry", "offline", "missing.zip", "Offline");
        seed_entry(&conn, "changed-entry", "live", "book.zip", "Changed");
        conn.execute("UPDATE versions SET status='missing',file_size=100,file_mtime=1,cover_sha1=?1,cover_hash_version=1 WHERE book_id='offline-entry'", [&cached_hash]).unwrap();
        conn.execute("UPDATE versions SET file_size=1,file_mtime=0,cover_sha1=?1,cover_hash_version=1 WHERE book_id='changed-entry'", [&cached_hash]).unwrap();
    }
    fs::rename(&offline_root, moved_root).unwrap();
    let state = Arc::new(state);

    let (offline_status, offline) = api(
        router(state.clone()),
        "POST",
        "/api/entries/offline-entry/eh-lookup",
        Some(r#"{"mode":"cover"}"#),
    )
    .await;
    assert_eq!(offline_status, StatusCode::OK);
    assert_eq!(offline["candidates"], json!([]));
    let (changed_status, changed) = api(
        router(state),
        "POST",
        "/api/entries/changed-entry/eh-lookup",
        Some(r#"{"mode":"cover"}"#),
    )
    .await;
    assert_eq!(changed_status, StatusCode::OK);
    assert_eq!(changed["candidates"], json!([]));

    let requests = requests.await.unwrap();
    assert!(requests[0].contains(&format!("f_shash={cached_hash}")));
    assert!(requests[1].contains(&format!("f_shash={current_hash}")));
    assert!(!requests[1].contains(&format!("f_shash={cached_hash}")));
}

#[tokio::test]
async fn open_accepts_both_field_spellings_and_keeps_latest_timestamp() {
    let temp = tempfile::tempdir().unwrap();
    let state = Arc::new(AppState::open(temp.path().join("data"), Some("secret".into())).unwrap());
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(&conn, "entry", "root", "book.zip", "book");
    }
    let app = router(state.clone());

    let (status, first) = post_open(app.clone(), r#"{"event_id":"first","opened_at":30}"#).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(first["open_count"], 1);
    assert_eq!(first["last_opened_at"], 30);
    assert!(first.get("openCount").is_none());

    let (status, second) = post_open(app.clone(), r#"{"eventId":"second","openedAt":40}"#).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(second["open_count"], 2);
    assert_eq!(second["last_opened_at"], 40);

    let (_, older) = post_open(app.clone(), r#"{"event_id":"older","opened_at":25}"#).await;
    assert_eq!(older["open_count"], 3);
    assert_eq!(older["last_opened_at"], 40);

    let (_, duplicate) = post_open(app, r#"{"eventId":"first","openedAt":50}"#).await;
    assert_eq!(duplicate["open_count"], 3);
    assert_eq!(duplicate["last_opened_at"], 40);
    let conn = state.db.lock().unwrap();
    assert_eq!(
        conn.query_row(
            "SELECT book_id,version_id FROM open_events WHERE id='first'",
            [],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        )
        .unwrap(),
        ("entry".to_owned(), "entry".to_owned())
    );
}

#[tokio::test]
async fn deleting_a_root_with_entries_conflicts_and_preserves_history() {
    let temp = tempfile::tempdir().unwrap();
    let collection = temp.path().join("collection");
    let second_collection = temp.path().join("second-collection");
    std::fs::create_dir(&collection).unwrap();
    std::fs::create_dir(&second_collection).unwrap();
    let state = Arc::new(AppState::open(temp.path().join("data"), Some("secret".into())).unwrap());
    {
        let conn = state.db.lock().unwrap();
        conn.execute(
            "INSERT INTO roots VALUES('root','root',?1,'[]',0)",
            [collection.to_string_lossy().as_ref()],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO roots VALUES('second','Second',?1,'[]',0)",
            [second_collection.to_string_lossy().as_ref()],
        )
        .unwrap();
        seed_entry(&conn, "entry", "root", "book.zip", "book");
        conn.execute(
            "UPDATE versions SET status='missing' WHERE book_id='entry'",
            [],
        )
        .unwrap();
        conn.execute(
                "INSERT INTO open_events(id,book_id,version_id,opened_at) VALUES('opened','entry','entry',1)",
                [],
            )
            .unwrap();
        conn.execute(
                "INSERT INTO versions(id,book_id,root_id,relative_path,status,title,created_at,updated_at) VALUES('other-version','entry','second','other.zip','missing','other',1,1)",
                [],
            )
            .unwrap();
    }
    let app = router(state.clone());
    let (status, refusal) = api(app.clone(), "DELETE", "/api/roots/root", None).await;
    assert_eq!(status, StatusCode::CONFLICT);
    let message = refusal["error"].as_str().unwrap();
    assert!(message.contains("already has indexed books"));
    assert!(message.contains("preserve your library edits and history"));
    assert!(message.contains("edit its label or excluded folders"));
    assert!(!message.contains("remove its entries"));
    let (status, _) = api(app.clone(), "DELETE", "/api/roots/second", None).await;
    assert_eq!(status, StatusCode::CONFLICT);
    {
        let conn = state.db.lock().unwrap();
        assert_eq!(
            conn.query_row("SELECT count(*) FROM roots", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            2
        );
        assert_eq!(
            conn.query_row("SELECT status FROM entries WHERE id='entry'", [], |r| {
                r.get::<_, String>(0)
            })
            .unwrap(),
            "missing"
        );
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM versions WHERE root_id='root' AND book_id='entry'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            1
        );
        assert_eq!(
                conn.query_row(
                    "SELECT count(*) FROM open_events WHERE id='opened' AND book_id='entry' AND version_id='entry'",
                    [],
                    |r| r.get::<_, i64>(0)
                )
                .unwrap(),
                1
            );
    }

    state
        .db
        .lock()
        .unwrap()
        .execute("DELETE FROM books WHERE id='entry'", [])
        .unwrap();
    let response = app
        .oneshot(
            Request::builder()
                .method("DELETE")
                .uri("/api/roots/root")
                .header(header::AUTHORIZATION, "Bearer secret")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    let (status, _) = api(router(state), "DELETE", "/api/roots/second", None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert!(collection.is_dir());
    assert!(second_collection.is_dir());
}

#[tokio::test]
async fn editing_root_without_its_path_preserves_another_clients_relocation() {
    let temp = tempfile::tempdir().unwrap();
    let collection = temp.path().join("collection");
    fs::create_dir(&collection).unwrap();
    let collection_path = collection.to_string_lossy().into_owned();
    let state = Arc::new(AppState::open(temp.path().join("data"), Some("secret".into())).unwrap());
    {
        let conn = state.db.lock().unwrap();
        conn.execute(
            "INSERT INTO roots VALUES('root','Library',?1,'[]',0)",
            [&collection_path],
        )
        .unwrap();
        seed_entry(&conn, "entry", "root", "book.zip", "Book");
    }
    let relocated = temp.path().join("relocated-collection");
    fs::rename(&collection, &relocated).unwrap();
    let relocated_path = fs::canonicalize(&relocated)
        .unwrap()
        .to_string_lossy()
        .into_owned();

    let app = router(state);
    let path_update = serde_json::json!({ "serverPath": relocated_path }).to_string();
    let (status, moved) = api(app.clone(), "PATCH", "/api/roots/root", Some(&path_update)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(moved["serverPath"], relocated_path);

    // This request represents a stale edit form that only changed its label and exclusions.
    let (status, updated) = api(
        app.clone(),
        "PATCH",
        "/api/roots/root",
        Some(r#"{"label":"Offline NAS","exclusions":["@eaDir"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(updated["label"], "Offline NAS");
    assert_eq!(updated["exclusions"], serde_json::json!(["@eaDir"]));
    assert_eq!(updated["serverPath"], relocated_path);

    let (status, roots) = api(app.clone(), "GET", "/api/roots", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(roots["roots"][0]["label"], "Offline NAS");
    assert_eq!(
        roots["roots"][0]["exclusions"],
        serde_json::json!(["@eaDir"])
    );
    assert_eq!(roots["roots"][0]["serverPath"], relocated_path);

    let (status, entries) = api(app, "GET", "/api/entries", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(entries["total"], 1);
    assert_eq!(entries["entries"][0]["id"], "entry");
    assert_eq!(entries["entries"][0]["rootId"], "root");
}

#[tokio::test]
async fn relocating_root_keeps_archive_identity_and_edits_after_scan() {
    let temp = tempfile::tempdir().unwrap();
    let data_dir = temp.path().join("data");
    let collection = temp.path().join("collection");
    let relocated = temp.path().join("mounted-collection");
    fs::create_dir(&collection).unwrap();
    let archive = collection.join("same-relative-path.zip");
    make_archive_with_pages(&archive, 3, 2);
    let archive_before = fs::read(&archive).unwrap();
    let collection_path = collection.to_string_lossy().into_owned();
    let state = Arc::new(AppState::open(data_dir.clone(), Some("secret".into())).unwrap());
    state
        .db
        .lock()
        .unwrap()
        .execute(
            "INSERT INTO roots VALUES('root','Library',?1,'[]',0)",
            [&collection_path],
        )
        .unwrap();

    let scan = start_scan(&state, "root").await;
    wait_for_scan(&state, &scan).await;
    let app = router(state.clone());
    let (status, entries) = api(app.clone(), "GET", "/api/entries", None).await;
    assert_eq!(status, StatusCode::OK);
    let book_id = entries["entries"][0]["id"].as_str().unwrap();
    let version_id: String = state.db.lock().unwrap().query_row(
            "SELECT id FROM versions WHERE book_id=?1 AND root_id='root' AND relative_path='same-relative-path.zip'",
            [book_id], |row| row.get(0),
        ).unwrap();
    let (status, _) = api(
        app.clone(),
        "PATCH",
        &format!("/api/entries/{book_id}"),
        Some(r#"{"customTitle":"Kept title","note":"Kept note","localTags":["series:kept"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let invalid_path_update = serde_json::json!({ "serverPath": data_dir }).to_string();
    let (status, _) = api(
        app.clone(),
        "PATCH",
        "/api/roots/root",
        Some(&invalid_path_update),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, roots) = api(app.clone(), "GET", "/api/roots", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(roots["roots"][0]["serverPath"], collection_path);

    let scan = start_scan(&state, "root").await;
    wait_for_scan(&state, &scan).await;
    fs::rename(&collection, &relocated).unwrap();
    let relocated_path = fs::canonicalize(&relocated)
        .unwrap()
        .to_string_lossy()
        .into_owned();
    let path_update = serde_json::json!({ "serverPath": relocated_path }).to_string();
    let (status, updated) = api(app.clone(), "PATCH", "/api/roots/root", Some(&path_update)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(updated["serverPath"], relocated_path);

    let scan = start_scan(&state, "root").await;
    wait_for_scan(&state, &scan).await;
    let (status, entry) = api(app.clone(), "GET", &format!("/api/entries/{book_id}"), None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(entry["id"], book_id);
    assert_eq!(entry["rootId"], "root");
    assert_eq!(entry["relativePath"], "same-relative-path.zip");
    assert_eq!(entry["customTitle"], "Kept title");
    assert_eq!(entry["note"], "Kept note");
    assert_eq!(entry["localTags"], serde_json::json!(["series:kept"]));
    assert_eq!(entry["versions"][0]["versionId"], version_id);
    assert_eq!(
        fs::read(relocated.join("same-relative-path.zip")).unwrap(),
        archive_before
    );
    assert_eq!(fs::read_dir(&relocated).unwrap().count(), 1);
}

#[tokio::test]
async fn versions_attach_keep_file_state_personal_edits_and_version_open_history() {
    let temp = tempfile::tempdir().unwrap();
    let data = temp.path().join("data");
    let old_root = temp.path().join("old");
    let new_root = temp.path().join("new");
    fs::create_dir(&old_root).unwrap();
    fs::create_dir(&new_root).unwrap();
    let archive = new_root.join("replacement-edition.zip");
    make_archive_with_pages(&archive, 3, 3);
    let (api_base, mock) = mock_eh(vec![
            r#"{"gmetadata":[{"gid":22,"token":"bb","title":"Edition EH","title_jpn":"版","category":"Manga","tags":["artist:edition"]}]}"#.into(),
            r#"{"gmetadata":[{"gid":23,"token":"cc","title":"Legacy bound","tags":["artist:legacy"]}]}"#.into(),
            r#"{"gmetadata":[{"gid":23,"token":"cc","title":"Legacy refreshed","tags":["artist:updated"]}]}"#.into(),
            r#"{"gmetadata":[{"gid":11,"token":"aa","title":"Original refreshed","tags":["artist:original-updated"]}]}"#.into(),
        ])
        .await;
    let mut state = AppState::open(data, Some("secret".into())).unwrap();
    state.eh = EhClient::new("https://e-hentai.org", &api_base).unwrap();
    let state = Arc::new(state);
    {
        let conn = state.db.lock().unwrap();
        conn.execute(
            "INSERT INTO roots VALUES('old','Old',?1,'[]',0)",
            [old_root.to_string_lossy().as_ref()],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO roots VALUES('new','New',?1,'[]',0)",
            [new_root.to_string_lossy().as_ref()],
        )
        .unwrap();
        seed_entry(&conn, "book", "old", "original-name.zip", "Original name");
        conn.execute("UPDATE versions SET status='missing',page_count=5,file_size=100,eh_gid='11',eh_token='aa',eh_domain='e-hentai.org',eh_bind_source='manual',eh_title='Original EH' WHERE id='book'", []).unwrap();
        conn.execute(
            "INSERT INTO version_tags VALUES('book','artist:original')",
            [],
        )
        .unwrap();
        conn.execute(
            "UPDATE books SET custom_title='Personal',note='Kept note' WHERE id='book'",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO book_tags VALUES('book','series:kept','local')",
            [],
        )
        .unwrap();
    }
    let scan = start_scan(&state, "new").await;
    wait_for_scan(&state, &scan).await;
    let version_id: String = state
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT id FROM versions WHERE root_id='new' AND relative_path='replacement-edition.zip'",
                [],
                |row| row.get(0),
            )
            .unwrap();
    let app = router(state.clone());
    let (status, missing_search) = api(
        app.clone(),
        "GET",
        "/api/entries?status=missing&q=original%20name&includeTags=series%3Akept",
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(missing_search["total"], 1);

    let (status, checked_open) = api(
        app.clone(),
        "POST",
        &format!("/api/entries/{version_id}/open"),
        Some(r#"{"eventId":"checked","openedAt":10}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(checked_open["open_count"], 1);
    let (status, bound) = api(
        app.clone(),
        "POST",
        &format!("/api/versions/{version_id}/eh-bind"),
        Some(r#"{"url":"https://e-hentai.org/g/22/bb/"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(bound["ehTitle"], "Edition EH");

    let (status, attached) = api(
        app.clone(),
        "POST",
        "/api/entries/book/versions",
        Some(&format!(r#"{{"versionId":"{version_id}"}}"#)),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(attached["id"], "book");
    assert_eq!(attached["customTitle"], "Personal");
    assert_eq!(attached["note"], "Kept note");
    assert_eq!(attached["localTags"], json!(["series:kept"]));
    assert_eq!(attached["status"], "active");
    assert_eq!(attached["versions"].as_array().unwrap().len(), 2);
    let original = attached["versions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|version| version["versionId"] == "book")
        .unwrap();
    let edition = attached["versions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|version| version["versionId"] == version_id)
        .unwrap();
    assert_eq!(original["status"], "missing");
    assert_eq!(original["pageCount"], 5);
    assert_eq!(original["ehTitle"], "Original EH");
    assert_eq!(original["ehTags"], json!(["artist:original"]));
    assert_eq!(edition["status"], "active");
    assert_eq!(edition["pageCount"], 3);
    assert_eq!(edition["ehTitle"], "Edition EH");
    assert_eq!(
        edition["ehTags"],
        json!(["artist:edition", "category:manga"])
    );
    assert_eq!(attached["rootId"], "new");
    assert_eq!(attached["relativePath"], "replacement-edition.zip");
    assert_eq!(attached["pageCount"], 3);
    assert_eq!(attached["ehGid"], "22");
    assert_eq!(attached["ehTitle"], "Edition EH");
    assert_eq!(
        attached["ehTags"],
        json!(["artist:edition", "category:manga"])
    );

    let (status, found_by_root) = api(app.clone(), "GET", "/api/entries?rootId=new", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(found_by_root["total"], 1);
    assert_eq!(found_by_root["entries"][0]["id"], "book");
    assert_eq!(found_by_root["entries"][0]["rootId"], "new");
    assert_eq!(
        found_by_root["entries"][0]["relativePath"],
        "replacement-edition.zip"
    );
    assert_eq!(found_by_root["entries"][0]["coverKey"], edition["coverKey"]);
    assert_eq!(found_by_root["entries"][0]["ehGid"], "22");
    assert_eq!(
        found_by_root["entries"][0]["ehTags"],
        json!(["artist:edition", "category:manga"])
    );

    let (status, default_open) = api(
        app.clone(),
        "POST",
        "/api/entries/book/open",
        Some(r#"{"eventId":"default-open","openedAt":20}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(default_open["open_count"], 2);
    let (status, duplicate_open) = api(
        app.clone(),
        "POST",
        "/api/entries/book/open",
        Some(&format!(
            r#"{{"eventId":"default-open","openedAt":30,"versionId":"book"}}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(duplicate_open["open_count"], 2);
    let opened_version: String = state
        .db
        .lock()
        .unwrap()
        .query_row(
            "SELECT version_id FROM open_events WHERE id='default-open'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(opened_version, version_id);

    let (status, legacy_bound) = api(
        app.clone(),
        "POST",
        "/api/entries/book/eh-bind",
        Some(r#"{"url":"https://e-hentai.org/g/23/cc/"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(legacy_bound["versionId"], version_id);
    assert_eq!(legacy_bound["ehTitle"], "Legacy bound");

    let (status, refreshed) = api(
        app.clone(),
        "POST",
        "/api/entries/book/eh-refresh",
        Some("{}"),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(refreshed["versionId"], version_id);
    assert_eq!(refreshed["status"], "active");
    assert_eq!(refreshed["ehTitle"], "Legacy refreshed");

    let (status, original_refreshed) = api(
        app.clone(),
        "POST",
        "/api/versions/book/eh-refresh",
        Some("{}"),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(original_refreshed["versionId"], "book");
    assert_eq!(original_refreshed["status"], "missing");
    assert_eq!(original_refreshed["ehTitle"], "Original refreshed");
    let (status, detail) = api(app.clone(), "GET", "/api/entries/book", None).await;
    assert_eq!(status, StatusCode::OK);
    let original_after = detail["versions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|version| version["versionId"] == "book")
        .unwrap();
    let edition_after = detail["versions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|version| version["versionId"] == version_id)
        .unwrap();
    assert_eq!(original_after["ehTitle"], "Original refreshed");
    assert_eq!(original_after["ehTags"], json!(["artist:original-updated"]));
    assert_eq!(edition_after["ehTitle"], "Legacy refreshed");
    assert_eq!(edition_after["ehTags"], json!(["artist:updated"]));

    let cover_key = edition_after["coverKey"].as_str().unwrap();
    fs::remove_file(state.covers_dir.join(cover_key)).unwrap();
    let (status, _) = api(
        app.clone(),
        "GET",
        &format!("/api/covers/{cover_key}"),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(state.covers_dir.join(cover_key).is_file());

    let (status, _) = api(app.clone(), "DELETE", "/api/roots/new", None).await;
    assert_eq!(status, StatusCode::CONFLICT);
    let old_size = fs::metadata(&archive).unwrap().len();
    make_archive_with_pages(&archive, 8, 4);
    let scan = start_scan(&state, "new").await;
    wait_for_scan(&state, &scan).await;
    let (parent_book, pages, size, eh_title): (String, i64, i64, Option<String>) = state
        .db
        .lock()
        .unwrap()
        .query_row(
            "SELECT book_id,page_count,file_size,eh_title FROM versions WHERE id=?1",
            [&version_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .unwrap();
    assert_eq!(parent_book, "book");
    assert_eq!(pages, 4);
    assert_ne!(size as u64, old_size);
    assert_eq!(eh_title.as_deref(), Some("Legacy refreshed"));
    let conn = state.db.lock().unwrap();
    assert_eq!(
        conn.query_row(
            "SELECT count(*) FROM books WHERE id=?1",
            [&version_id],
            |row| row.get::<_, i64>(0)
        )
        .unwrap(),
        0
    );
    assert_eq!(
        conn.query_row("SELECT updated_at FROM books WHERE id='book'", [], |row| {
            row.get::<_, i64>(0)
        })
        .unwrap()
            > 0,
        true
    );
    drop(conn);
    make_archive_with_pages(&new_root.join("no-eh-version.zip"), 2, 2);
    let scan = start_scan(&state, "new").await;
    wait_for_scan(&state, &scan).await;
    let no_eh_version: String = state
        .db
        .lock()
        .unwrap()
        .query_row(
            "SELECT id FROM versions WHERE root_id='new' AND relative_path='no-eh-version.zip'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    let (status, no_eh_attach) = api(
        app.clone(),
        "POST",
        "/api/entries/book/versions",
        Some(&format!(r#"{{"versionId":"{no_eh_version}"}}"#)),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(no_eh_attach["versions"].as_array().unwrap().len(), 3);
    let no_eh = no_eh_attach["versions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|version| version["versionId"] == no_eh_version)
        .unwrap();
    assert_eq!(no_eh["ehGid"], Value::Null);

    {
        let conn = state.db.lock().unwrap();
        seed_entry(
            &conn,
            "edited-source",
            "new",
            "edited-source.zip",
            "Edited source",
        );
        conn.execute(
            "UPDATE books SET custom_title='separate personal title' WHERE id='edited-source'",
            [],
        )
        .unwrap();
    }
    let (status, _) = api(
        app,
        "POST",
        "/api/entries/book/versions",
        Some(r#"{"versionId":"edited-source"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(
        state
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT book_id FROM versions WHERE id='edited-source'",
                [],
                |row| row.get::<_, String>(0)
            )
            .unwrap(),
        "edited-source"
    );
    assert_eq!(mock.await.unwrap(), 4);
}

#[tokio::test]
async fn batch_refresh_visits_each_active_bound_version_of_a_book() {
    let temp = tempfile::tempdir().unwrap();
    let (api_base, mock) = mock_eh(vec![
        r#"{"gmetadata":[{"gid":1,"token":"aa","title":"First refreshed","tags":[]}]}"#.into(),
        r#"{"gmetadata":[{"gid":2,"token":"bb","title":"Second refreshed","tags":[]}]}"#.into(),
    ])
    .await;
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new("https://e-hentai.org", &api_base).unwrap();
    state.eh_settings.lock().unwrap().interval = 0;
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(&conn, "book", "root", "first.zip", "First");
        conn.execute("INSERT INTO versions(id,book_id,root_id,relative_path,status,title,eh_gid,eh_token,eh_domain,eh_bind_source,created_at,updated_at) VALUES('second','book','root','second.zip','active','Second','2','bb','e-hentai.org','manual',1,1)", []).unwrap();
        conn.execute("INSERT INTO versions(id,book_id,root_id,relative_path,status,title,eh_gid,eh_token,eh_domain,eh_bind_source,created_at,updated_at) VALUES('missing','book','root','missing.zip','missing','Missing','3','cc','e-hentai.org','manual',2,2)", []).unwrap();
        conn.execute("UPDATE versions SET eh_gid='1',eh_token='aa',eh_domain='e-hentai.org',eh_bind_source='manual' WHERE id='book'", []).unwrap();
        conn.execute(
            "UPDATE books SET custom_title='Effective book title' WHERE id='book'",
            [],
        )
        .unwrap();
    }
    let state = Arc::new(state);
    let app = router(state.clone());
    let (status, _result) = api(
        app,
        "POST",
        "/api/eh/jobs",
        Some(r#"{"kind":"refresh","entryIds":["book"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let job = tokio::time::timeout(std::time::Duration::from_secs(3), async {
        loop {
            let (_, body) = api(router(state.clone()), "GET", "/api/eh/jobs", None).await;
            if body["job"]["status"] != "running" {
                break body["job"].clone();
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(job["total"], 2);
    assert_eq!(job["processed"], 2);
    assert_eq!(job["status"], "completed");
    assert_eq!(job["results"][0]["versionId"], "book");
    assert_eq!(job["results"][1]["versionId"], "second");
    assert_eq!(job["results"][0]["title"], "Effective book title");
    assert_eq!(job["results"][1]["title"], "Effective book title");
    assert_eq!(mock.await.unwrap(), 2);
}

#[tokio::test]
async fn refresh_job_continues_after_a_single_entry_write_is_rejected() {
    let temp = tempfile::tempdir().unwrap();
    let (api_base, mock) = mock_eh(vec![
        r#"{"gmetadata":[{"gid":1,"token":"aa","title":"Rejected A","tags":[]}]}"#.into(),
        r#"{"gmetadata":[{"gid":2,"token":"bb","title":"Updated B","tags":[]}]}"#.into(),
    ])
    .await;
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new("https://e-hentai.org", &api_base).unwrap();
    state.eh_settings.lock().unwrap().interval = 0;
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(&conn, "a", "root", "a.zip", "A");
        seed_entry(&conn, "b", "root", "b.zip", "B");
        conn.execute("UPDATE versions SET eh_gid='1',eh_token='aa',eh_domain='e-hentai.org',eh_bind_source='manual' WHERE id='a'", []).unwrap();
        conn.execute("UPDATE versions SET eh_gid='2',eh_token='bb',eh_domain='e-hentai.org',eh_bind_source='manual' WHERE id='b'", []).unwrap();
        conn.execute_batch("CREATE TRIGGER reject_a_metadata BEFORE UPDATE OF eh_title ON versions WHEN OLD.id='a' BEGIN SELECT RAISE(ABORT,'metadata write rejected for A'); END;").unwrap();
    }
    let state = Arc::new(state);
    let (status, _) = api(
        router(state.clone()),
        "POST",
        "/api/eh/jobs",
        Some(r#"{"kind":"refresh","entryIds":["a","b"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let job = tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            let (_, body) = api(router(state.clone()), "GET", "/api/eh/jobs", None).await;
            if body["job"]["status"] != "running" {
                break body["job"].clone();
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(job["status"], "completed");
    assert_eq!(job["processed"], 2);
    assert_eq!(job["results"][0]["entryId"], "a");
    assert_eq!(job["results"][0]["kind"], "failed");
    assert!(
        job["results"][0]["message"]
            .as_str()
            .unwrap()
            .contains("metadata write rejected for A")
    );
    assert_eq!(job["results"][1]["entryId"], "b");
    assert_eq!(job["results"][1]["kind"], "refreshed");
    let (_, entry) = api(router(state), "GET", "/api/entries/b", None).await;
    assert_eq!(entry["ehTitle"], "Updated B");
    assert_eq!(mock.await.unwrap(), 2);
}

#[tokio::test]
async fn lookup_job_reuses_auto_binding_and_refreshes_existing_bindings() {
    let temp = tempfile::tempdir().unwrap();
    let metadata = r#"{"gmetadata":[{"gid":9,"token":"deadbeef00","title":"Found gallery","tags":["artist:fixture"]}]}"#;
    let (base, mock) = mock_auto_lookup(metadata.into(), 3).await;
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &base).unwrap();
    state.eh_settings.lock().unwrap().interval = 0;
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(&conn, "unbound", "root", "unbound.zip", "Unbound title");
        seed_entry(&conn, "bound", "root", "bound.zip", "Bound title");
        conn.execute("UPDATE versions SET eh_gid='9',eh_token='deadbeef00',eh_domain='e-hentai.org',eh_bind_source='manual' WHERE book_id='bound'", []).unwrap();
    }
    let state = Arc::new(state);
    let (status, started) = api(
        router(state.clone()),
        "POST",
        "/api/eh/jobs",
        Some(r#"{"kind":"lookup","entryIds":["unbound","bound","unbound"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let job = tokio::time::timeout(std::time::Duration::from_secs(3), async {
        loop {
            let (_, body) = api(router(state.clone()), "GET", "/api/eh/jobs", None).await;
            if body["job"]["status"] != "running" {
                break body["job"].clone();
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(job["id"], started["job"]["id"]);
    assert_eq!(job["status"], "completed");
    assert_eq!(job["total"], 2);
    assert_eq!(job["processed"], 2);
    assert_eq!(job["results"][0]["kind"], "matched");
    assert_eq!(job["results"][0]["versionId"], "unbound");
    assert_eq!(job["results"][1]["kind"], "refreshed");
    let (status, entry) = api(router(state), "GET", "/api/entries/unbound", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(entry["ehGid"], "9");
    assert_eq!(entry["ehBindSource"], "auto");
    assert_eq!(entry["ehTitle"], "Found gallery");
    assert!(mock.await.unwrap().len() == 3);
}

#[tokio::test]
async fn lookup_job_preserves_match_kinds_when_metadata_errors_are_recorded() {
    let temp = tempfile::tempdir().unwrap();
    let metadata_error =
        r#"{"gmetadata":[{"gid":9,"token":"deadbeef00","error":"temporarily unavailable"}]}"#;
    let (base, mock) = mock_auto_lookup(metadata_error.into(), 3).await;
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &base).unwrap();
    state.eh_settings.lock().unwrap().interval = 0;
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(
            &conn,
            "unbound",
            "root",
            "unbound.zip",
            "Unbound original title",
        );
        seed_entry(&conn, "bound", "root", "bound.zip", "Bound original title");
        conn.execute("UPDATE versions SET eh_gid='9',eh_token='deadbeef00',eh_domain='e-hentai.org',eh_bind_source='manual' WHERE book_id='bound'", []).unwrap();
    }
    let state = Arc::new(state);
    let (status, _) = api(
        router(state.clone()),
        "POST",
        "/api/eh/jobs",
        Some(r#"{"kind":"lookup","entryIds":["unbound","bound"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let job = tokio::time::timeout(std::time::Duration::from_secs(3), async {
        loop {
            let (_, body) = api(router(state.clone()), "GET", "/api/eh/jobs", None).await;
            if body["job"]["status"] != "running" {
                break body["job"].clone();
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(job["status"], "completed");
    assert_eq!(job["results"][0]["kind"], "matched");
    assert_eq!(job["results"][0]["message"], "temporarily unavailable");
    assert_eq!(job["results"][1]["kind"], "refreshed");
    assert_eq!(job["results"][1]["message"], "temporarily unavailable");
    assert_eq!(job["results"][0]["title"], "Unbound original title");
    mock.await.unwrap();
}

#[tokio::test]
async fn lookup_job_stops_after_explicit_rate_block_and_keeps_original_title() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let mock = tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let mut request = [0; 4096];
        let _ = stream.read(&mut request).await.unwrap();
        stream.write_all(b"HTTP/1.1 429 Too Many Requests\r\nContent-Type: text/html\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await.unwrap();
        tokio::time::timeout(std::time::Duration::from_millis(200), listener.accept())
            .await
            .is_ok()
    });
    let temp = tempfile::tempdir().unwrap();
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &base).unwrap();
    state.eh_settings.lock().unwrap().interval = 0;
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(
            &conn,
            "blocked",
            "root",
            "blocked.zip",
            "Original book title",
        );
        seed_entry(&conn, "later", "root", "later.zip", "Later book title");
    }
    let state = Arc::new(state);
    let (status, _) = api(
        router(state.clone()),
        "POST",
        "/api/eh/jobs",
        Some(r#"{"kind":"lookup","entryIds":["blocked","later"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let job = tokio::time::timeout(std::time::Duration::from_secs(3), async {
        loop {
            let (_, body) = api(router(state.clone()), "GET", "/api/eh/jobs", None).await;
            if body["job"]["status"] != "running" {
                break body["job"].clone();
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(job["status"], "blocked");
    assert_eq!(job["processed"], 1);
    assert_eq!(job["results"][0]["kind"], "failed");
    assert_eq!(job["results"][0]["message"], "E-Hentai returned HTTP 429");
    assert_eq!(job["results"][0]["title"], "Original book title");
    assert!(!mock.await.unwrap(), "the later book must not be requested");
}

#[tokio::test]
async fn cancelling_during_request_does_not_shorten_the_next_jobs_interval() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let (first_started_tx, first_started_rx) = tokio::sync::oneshot::channel();
    let (release_first_tx, release_first_rx) = tokio::sync::oneshot::channel();
    let mock = tokio::spawn(async move {
        let mut first_started_tx = Some(first_started_tx);
        let mut release_first_rx = Some(release_first_rx);
        let mut starts = Vec::new();
        for index in 0..3 {
            let (mut stream, _) = listener.accept().await.unwrap();
            starts.push(std::time::Instant::now());
            let mut request = Vec::new();
            let mut chunk = [0; 2048];
            loop {
                let count = stream.read(&mut chunk).await.unwrap();
                if count == 0 {
                    break;
                }
                request.extend_from_slice(&chunk[..count]);
                if let Some(end) = request
                    .windows(4)
                    .position(|window| window == b"\r\n\r\n")
                    .map(|p| p + 4)
                {
                    let headers = String::from_utf8_lossy(&request[..end]).to_ascii_lowercase();
                    let length = headers
                        .lines()
                        .find_map(|line| {
                            line.strip_prefix("content-length: ")
                                .and_then(|v| v.trim().parse::<usize>().ok())
                        })
                        .unwrap_or(0);
                    if request.len() >= end + length {
                        break;
                    }
                }
            }
            if index == 0 {
                first_started_tx.take().unwrap().send(()).unwrap();
                release_first_rx.take().unwrap().await.unwrap();
            }
            let raw = String::from_utf8_lossy(&request);
            let body_at = raw.find("\r\n\r\n").unwrap() + 4;
            let input: Value = serde_json::from_str(&raw[body_at..]).unwrap();
            let pair = &input["gidlist"][0];
            let body = format!(
                r#"{{"gmetadata":[{{"gid":{},"token":"{}","title":"Updated"}}]}}"#,
                pair[0],
                pair[1].as_str().unwrap()
            );
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(response.as_bytes()).await.unwrap();
        }
        starts[2].duration_since(starts[1])
    });
    let temp = tempfile::tempdir().unwrap();
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &base).unwrap();
    state.eh_settings.lock().unwrap().interval = 1;
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        for (id, gid) in [("first", "1"), ("next-a", "2"), ("next-b", "3")] {
            seed_entry(&conn, id, "root", &format!("{id}.zip"), id);
            conn.execute("UPDATE versions SET eh_gid=?2,eh_token='token',eh_domain='e-hentai.org',eh_bind_source='manual' WHERE id=?1", rusqlite::params![id,gid]).unwrap();
        }
    }
    let state = Arc::new(state);
    let (status, first_job) = api(
        router(state.clone()),
        "POST",
        "/api/eh/jobs",
        Some(r#"{"kind":"refresh","entryIds":["first"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    first_started_rx.await.unwrap();
    let first_id = first_job["job"]["id"].as_str().unwrap();
    let (status, _) = api(
        router(state.clone()),
        "POST",
        "/api/eh/jobs",
        Some(r#"{"kind":"refresh","entryIds":["next-a"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _) = api(
        router(state.clone()),
        "POST",
        &format!("/api/eh/jobs/{first_id}/cancel"),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    release_first_tx.send(()).unwrap();
    let first_done = tokio::time::timeout(std::time::Duration::from_secs(3), async {
        loop {
            let (_, body) = api(router(state.clone()), "GET", "/api/eh/jobs", None).await;
            if body["job"]["status"] != "running" {
                break body["job"].clone();
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(first_done["status"], "cancelled");
    assert_eq!(first_done["processed"], 1);

    let (status, _) = api(
        router(state.clone()),
        "POST",
        "/api/eh/jobs",
        Some(r#"{"kind":"refresh","entryIds":["next-a","next-b"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let second_done = tokio::time::timeout(std::time::Duration::from_secs(4), async {
        loop {
            let (_, body) = api(router(state.clone()), "GET", "/api/eh/jobs", None).await;
            if body["job"]["status"] != "running" {
                break body["job"].clone();
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(second_done["status"], "completed");
    assert_eq!(second_done["processed"], 2);
    assert!(mock.await.unwrap() >= std::time::Duration::from_millis(900));
}

#[tokio::test]
async fn lookup_job_cancellation_during_search_prevents_metadata_fetch() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let (first_started_tx, first_started_rx) = tokio::sync::oneshot::channel();
    let (release_first_tx, release_first_rx) = tokio::sync::oneshot::channel();
    let mock = tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let first_request = read_mock_request(&mut stream).await;
        first_started_tx.send(()).unwrap();
        release_first_rx.await.unwrap();
        let body = "<div class='itg'><a href='https://e-hentai.org/g/9/deadbeef00/'><div class='glink'>Candidate</div></a></div>";
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        stream.write_all(response.as_bytes()).await.unwrap();
        let second_request = tokio::time::timeout(Duration::from_millis(250), listener.accept())
            .await
            .is_ok();
        (first_request, second_request)
    });
    let temp = tempfile::tempdir().unwrap();
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &base).unwrap();
    {
        let mut settings = state.eh_settings.lock().unwrap();
        settings.interval = 0;
        settings.search_gid = true;
        settings.cookie_header = Some("ipb_member_id=4242; ipb_pass_hash=fictional-cancel".into());
        settings.send_cookies_to_e_hentai = true;
    }
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(&conn, "cancel", "root", "cancel [123].zip", "Cancel [123]");
    }
    let state = Arc::new(state);
    let (status, started) = api(
        router(state.clone()),
        "POST",
        "/api/eh/jobs",
        Some(r#"{"kind":"lookup","entryIds":["cancel"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let job_id = started["job"]["id"].as_str().unwrap();
    first_started_rx.await.unwrap();
    let (cancel_status, _) = api(
        router(state.clone()),
        "POST",
        &format!("/api/eh/jobs/{job_id}/cancel"),
        None,
    )
    .await;
    assert_eq!(cancel_status, StatusCode::ACCEPTED);
    release_first_tx.send(()).unwrap();
    let job = tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            let (_, body) = api(router(state.clone()), "GET", "/api/eh/jobs", None).await;
            if body["job"]["status"] != "running" {
                break body["job"].clone();
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(job["status"], "cancelled");
    assert_eq!(job["processed"], 0);
    let binding = state
        .db
        .lock()
        .unwrap()
        .query_row(
            "SELECT eh_gid FROM versions WHERE book_id='cancel'",
            [],
            |row| row.get::<_, Option<String>>(0),
        )
        .unwrap();
    assert_eq!(
        binding, None,
        "cancelled candidate must not create a binding"
    );
    let (first_request, second_request) = mock.await.unwrap();
    assert!(
        first_request
            .to_ascii_lowercase()
            .contains("cookie: ipb_member_id=4242; ipb_pass_hash=fictional-cancel; nw=1")
    );
    assert!(
        !second_request,
        "cancelled lookup must not fetch metadata for the candidate"
    );
}

#[tokio::test]
async fn lookup_job_keeps_committed_match_when_cancelled_during_metadata_request() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let (metadata_started_tx, metadata_started_rx) = tokio::sync::oneshot::channel();
    let (release_metadata_tx, release_metadata_rx) = tokio::sync::oneshot::channel();
    let mock = tokio::spawn(async move {
        let mut metadata_started_tx = Some(metadata_started_tx);
        let mut release_metadata_rx = Some(release_metadata_rx);
        let mut requests = Vec::new();
        for index in 0..2 {
            let (mut stream, _) = listener.accept().await.unwrap();
            let request = read_mock_request(&mut stream).await;
            if index == 1 {
                metadata_started_tx.take().unwrap().send(()).unwrap();
                release_metadata_rx.take().unwrap().await.unwrap();
            }
            let (content_type, body) = if index == 0 {
                (
                    "text/html",
                    "<div class='itg'><a href='https://e-hentai.org/g/9/deadbeef00/'><div class='glink'>Found gallery</div></a></div>".to_owned(),
                )
            } else {
                (
                    "application/json",
                    r#"{"gmetadata":[{"gid":9,"token":"deadbeef00","title":"Found gallery","tags":[]}]}"#.to_owned(),
                )
            };
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(response.as_bytes()).await.unwrap();
            requests.push(request);
        }
        requests
    });
    let temp = tempfile::tempdir().unwrap();
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &base).unwrap();
    state.eh_settings.lock().unwrap().interval = 0;
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(&conn, "cancel-after-bind", "root", "book.zip", "Book title");
    }
    let state = Arc::new(state);
    let (status, started) = api(
        router(state.clone()),
        "POST",
        "/api/eh/jobs",
        Some(r#"{"kind":"lookup","entryIds":["cancel-after-bind"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let job_id = started["job"]["id"].as_str().unwrap();
    metadata_started_rx.await.unwrap();
    let binding = state
        .db
        .lock()
        .unwrap()
        .query_row(
            "SELECT eh_gid FROM versions WHERE book_id='cancel-after-bind'",
            [],
            |row| row.get::<_, Option<String>>(0),
        )
        .unwrap();
    assert_eq!(binding.as_deref(), Some("9"));
    let (cancel_status, _) = api(
        router(state.clone()),
        "POST",
        &format!("/api/eh/jobs/{job_id}/cancel"),
        None,
    )
    .await;
    assert_eq!(cancel_status, StatusCode::ACCEPTED);
    release_metadata_tx.send(()).unwrap();
    let job = tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            let (_, body) = api(router(state.clone()), "GET", "/api/eh/jobs", None).await;
            if body["job"]["status"] != "running" {
                break body["job"].clone();
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(job["status"], "cancelled");
    assert_eq!(job["processed"], 1);
    assert_eq!(job["results"][0]["kind"], "matched");
    assert_eq!(job["results"][0]["entryId"], "cancel-after-bind");
    assert_eq!(mock.await.unwrap().len(), 2);
}

#[tokio::test]
async fn lookup_job_uses_revoked_credentials_for_each_fallback_search() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let (first_started_tx, first_started_rx) = tokio::sync::oneshot::channel();
    let (release_first_tx, release_first_rx) = tokio::sync::oneshot::channel();
    let mock = tokio::spawn(async move {
        let mut first_started_tx = Some(first_started_tx);
        let mut release_first_rx = Some(release_first_rx);
        let mut requests = Vec::new();
        for index in 0..2 {
            let (mut stream, _) = listener.accept().await.unwrap();
            let request = read_mock_request(&mut stream).await;
            if index == 0 {
                first_started_tx.take().unwrap().send(()).unwrap();
                release_first_rx.take().unwrap().await.unwrap();
            }
            let body = "<html><body><div class='nohits'>No results found</div></body></html>";
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(response.as_bytes()).await.unwrap();
            requests.push(request);
        }
        requests
    });
    let temp = tempfile::tempdir().unwrap();
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &base).unwrap();
    {
        let mut settings = state.eh_settings.lock().unwrap();
        settings.interval = 0;
        settings.search_gid = true;
        settings.cookie_header = Some("ipb_member_id=4242; ipb_pass_hash=fictional-revoked".into());
        settings.send_cookies_to_e_hentai = true;
    }
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(&conn, "revoke", "root", "revoke [123].zip", "Revoke [123]");
    }
    let state = Arc::new(state);
    let (status, _) = api(
        router(state.clone()),
        "POST",
        "/api/eh/jobs",
        Some(r#"{"kind":"lookup","entryIds":["revoke"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    first_started_rx.await.unwrap();
    {
        let mut settings = state.eh_settings.lock().unwrap();
        settings.cookie_header = None;
        settings.send_cookies_to_e_hentai = false;
    }
    release_first_tx.send(()).unwrap();
    let job = tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            let (_, body) = api(router(state.clone()), "GET", "/api/eh/jobs", None).await;
            if body["job"]["status"] != "running" {
                break body["job"].clone();
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(job["status"], "completed");
    assert_eq!(job["results"][0]["kind"], "no-match");
    let requests = mock.await.unwrap();
    assert_eq!(requests.len(), 2);
    assert!(
        requests[0]
            .to_ascii_lowercase()
            .contains("cookie: ipb_member_id=4242; ipb_pass_hash=fictional-revoked; nw=1")
    );
    assert!(!requests[1].to_ascii_lowercase().contains("cookie:"));
}

#[tokio::test]
async fn refresh_job_records_an_explicit_block_and_stops_before_the_next_gallery() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let mock = tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let mut request = [0; 4096];
        let _ = stream.read(&mut request).await.unwrap();
        stream.write_all(b"HTTP/1.1 429 Too Many Requests\r\nContent-Type: application/json\r\nContent-Length: 15\r\nConnection: close\r\n\r\n{\"error\":\"ban\"}").await.unwrap();
        tokio::time::timeout(std::time::Duration::from_millis(200), listener.accept())
            .await
            .is_ok()
    });
    let temp = tempfile::tempdir().unwrap();
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&base, &base).unwrap();
    state.eh_settings.lock().unwrap().interval = 0;
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        for (id, gid) in [("blocked", "1"), ("must-not-run", "2")] {
            seed_entry(&conn, id, "root", &format!("{id}.zip"), id);
            conn.execute("UPDATE versions SET eh_gid=?2,eh_token='token',eh_domain='e-hentai.org',eh_bind_source='manual' WHERE id=?1", rusqlite::params![id,gid]).unwrap();
        }
    }
    let state = Arc::new(state);
    let (status, _) = api(
        router(state.clone()),
        "POST",
        "/api/eh/jobs",
        Some(r#"{"kind":"refresh","entryIds":["blocked","must-not-run"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let job = tokio::time::timeout(std::time::Duration::from_secs(3), async {
        loop {
            let (_, body) = api(router(state.clone()), "GET", "/api/eh/jobs", None).await;
            if body["job"]["status"] != "running" {
                break body["job"].clone();
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(job["status"], "blocked");
    assert_eq!(job["processed"], 1);
    assert_eq!(job["results"][0]["kind"], "failed");
    assert!(
        !mock.await.unwrap(),
        "the later gallery must not be requested"
    );
}

#[tokio::test]
async fn cancelling_during_the_configured_interval_stops_promptly() {
    let temp = tempfile::tempdir().unwrap();
    let (api_base, mock) = mock_eh(vec![
        r#"{"gmetadata":[{"gid":1,"token":"aa","title":"Updated","tags":[]}] }"#.into(),
    ])
    .await;
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new("https://e-hentai.org", &api_base).unwrap();
    state.eh_settings.lock().unwrap().interval = 20;
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        for (id, gid) in [("first", "1"), ("second", "2")] {
            seed_entry(&conn, id, "root", &format!("{id}.zip"), id);
            conn.execute("UPDATE versions SET eh_gid=?2,eh_token='token',eh_domain='e-hentai.org',eh_bind_source='manual' WHERE id=?1", rusqlite::params![id,gid]).unwrap();
        }
    }
    let state = Arc::new(state);
    let (status, started) = api(
        router(state.clone()),
        "POST",
        "/api/eh/jobs",
        Some(r#"{"kind":"refresh","entryIds":["first","second"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let job_id = started["job"]["id"].as_str().unwrap();
    tokio::time::timeout(std::time::Duration::from_secs(3), async {
        loop {
            let (_, body) = api(router(state.clone()), "GET", "/api/eh/jobs", None).await;
            if body["job"]["processed"] == 1 {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    let started_cancel = std::time::Instant::now();
    let (status, _) = api(
        router(state.clone()),
        "POST",
        &format!("/api/eh/jobs/{job_id}/cancel"),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let job = tokio::time::timeout(std::time::Duration::from_secs(1), async {
        loop {
            let (_, body) = api(router(state.clone()), "GET", "/api/eh/jobs", None).await;
            if body["job"]["status"] != "running" {
                break body["job"].clone();
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(job["status"], "cancelled");
    assert_eq!(job["processed"], 1);
    assert!(started_cancel.elapsed() < std::time::Duration::from_secs(1));
    assert_eq!(mock.await.unwrap(), 1);
}

#[tokio::test]
async fn legacy_lookup_uses_active_book_representative_and_version_lookup_is_scoped() {
    let temp = tempfile::tempdir().unwrap();
    let (api_base, mock) = mock_auto_lookup(r#"{"gmetadata":[]}"#.into(), 4).await;
    let mut state = AppState::open(temp.path().join("data"), Some("secret".into())).unwrap();
    state.eh = EhClient::new(&api_base, &api_base).unwrap();
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(
            &conn,
            "book",
            "root",
            "missing-original.zip",
            "Missing original",
        );
        conn.execute(
                "UPDATE versions SET status='missing',eh_gid='11',eh_token='aa',eh_domain='e-hentai.org',eh_bind_source='auto',eh_title='Original EH' WHERE id='book'",
                [],
            )
            .unwrap();
        conn.execute("INSERT INTO versions(id,book_id,root_id,relative_path,status,title,eh_gid,eh_token,eh_domain,eh_bind_source,eh_title,created_at,updated_at) VALUES('active-version','book','root','active-edition.zip','active','Active edition','22','bb','e-hentai.org','manual','Active EH',5,5)", []).unwrap();
        conn.execute("INSERT INTO version_tags VALUES('book','artist:original'),('active-version','artist:active')", []).unwrap();
    }
    let state = Arc::new(state);
    let app = router(state.clone());
    let (status, list) = api(app.clone(), "GET", "/api/entries", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(list["entries"][0]["ehGid"], "22");
    assert_eq!(list["entries"][0]["ehTags"], json!(["artist:active"]));
    let (status, legacy) = api(
        app.clone(),
        "POST",
        "/api/entries/book/eh-lookup",
        Some(r#"{"mode":"title"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(legacy["query"], "Active edition");

    let (status, explicit) = api(
        app.clone(),
        "POST",
        "/api/versions/book/eh-lookup",
        Some(r#"{"mode":"title"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(explicit["query"], "Missing original");

    let (status, explicit_auto) = api(
        app.clone(),
        "POST",
        "/api/versions/book/eh-lookup",
        Some(r#"{"mode":"auto","autoBind":false}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(explicit_auto["entry"]["versionId"], "book");
    assert_eq!(explicit_auto["entry"]["status"], "missing");

    let (status, auto_filtered) =
        api(app.clone(), "GET", "/api/entries?ehBindSource=auto", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(auto_filtered["total"], 0);

    {
        let conn = state.db.lock().unwrap();
        conn.execute(
            "UPDATE versions SET eh_bind_source='auto' WHERE id='active-version'",
            [],
        )
        .unwrap();
    }
    let (status, auto_filtered) =
        api(app.clone(), "GET", "/api/entries?ehBindSource=auto", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(auto_filtered["total"], 1);
    assert_eq!(auto_filtered["entries"][0]["ehBindSource"], "auto");

    let (status, cross_version_tag) = api(
        app.clone(),
        "GET",
        "/api/entries?includeTags=artist%3Aoriginal",
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(cross_version_tag["total"], 1);

    let (status, confirmed) = api(
        app.clone(),
        "POST",
        "/api/entries/book/eh-bind",
        Some(r#"{"url":"https://e-hentai.org/g/22/bb/"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(confirmed["ehBindSource"], "manual");
    let (status, auto_filtered) = api(app, "GET", "/api/entries?ehBindSource=auto", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(auto_filtered["total"], 0);
    assert_eq!(mock.await.unwrap().len(), 4);
}

#[tokio::test]
async fn list_filters_use_representative_binding_and_any_version_index_errors() {
    let temp = tempfile::tempdir().unwrap();
    let state = Arc::new(AppState::open(temp.path().join("data"), Some("secret".into())).unwrap());
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(
            &conn,
            "rep-bound",
            "root",
            "rep-bound.zip",
            "Representative bound",
        );
        conn.execute("UPDATE versions SET eh_gid='1',eh_token='aa',eh_domain='e-hentai.org',eh_bind_source='manual' WHERE id='rep-bound'", []).unwrap();
        conn.execute("INSERT INTO versions(id,book_id,root_id,relative_path,status,title,created_at,updated_at) VALUES('unbound-sibling','rep-bound','root','unbound-sibling.zip','active','Unbound sibling',1,1)", []).unwrap();
        seed_entry(
            &conn,
            "rep-unbound",
            "root",
            "rep-unbound.zip",
            "Representative unbound",
        );
        conn.execute("INSERT INTO versions(id,book_id,root_id,relative_path,status,title,created_at,updated_at,eh_gid,eh_token,eh_domain,eh_bind_source) VALUES('bound-sibling','rep-unbound','root','bound-sibling.zip','active','Bound sibling',1,1,'2','bb','e-hentai.org','manual')", []).unwrap();
        seed_entry(
            &conn,
            "sibling-error",
            "root",
            "sibling-error.zip",
            "Sibling error",
        );
        conn.execute("INSERT INTO versions(id,book_id,root_id,relative_path,status,title,created_at,updated_at,index_error) VALUES('error-sibling','sibling-error','root','error-sibling.zip','active','Error sibling',1,1,'damaged archive')", []).unwrap();
        conn.execute(
            "UPDATE versions SET index_error='representative error' WHERE id='sibling-error'",
            [],
        )
        .unwrap();
        seed_entry(&conn, "clean", "root", "clean.zip", "Clean");
        conn.execute("UPDATE books SET created_at=1 WHERE id='rep-bound'", [])
            .unwrap();
        conn.execute("UPDATE books SET created_at=2 WHERE id='rep-unbound'", [])
            .unwrap();
        conn.execute("UPDATE books SET created_at=3 WHERE id='sibling-error'", [])
            .unwrap();
        conn.execute("UPDATE books SET created_at=4 WHERE id='clean'", [])
            .unwrap();
    }
    let app = router(state);
    let (status, unbound) = api(app.clone(), "GET", "/api/entries?unbound=true", None).await;
    assert_eq!(status, StatusCode::OK, "{unbound}");
    assert_eq!(
        unbound["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["id"].as_str().unwrap())
            .collect::<Vec<_>>(),
        vec!["clean", "sibling-error", "rep-unbound"]
    );
    let (status, bound) = api(app.clone(), "GET", "/api/entries?unbound=false", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        bound["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["id"].as_str().unwrap())
            .collect::<Vec<_>>(),
        vec!["rep-bound"]
    );
    let (status, errors) = api(app.clone(), "GET", "/api/entries?hasIndexError=true", None).await;
    assert_eq!(status, StatusCode::OK, "{errors}");
    assert_eq!(errors["total"], 1);
    assert_eq!(errors["entries"][0]["id"], "sibling-error");
    let (status, clean_entries) =
        api(app.clone(), "GET", "/api/entries?hasIndexError=false", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(clean_entries["total"], 3);
    let (status, page) = api(
        app.clone(),
        "GET",
        "/api/entries?unbound=true&limit=1&offset=1",
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(page["total"], 3);
    assert_eq!(page["entries"][0]["id"], "sibling-error");
    let (status, _) = api(app, "GET", "/api/entries?hasIndexError=yes", None).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn search_tags_editing_sorting_and_pagination_work_together() {
    let temp = tempfile::tempdir().unwrap();
    let state = Arc::new(AppState::open(temp.path().join("data"), Some("secret".into())).unwrap());
    {
        let conn = state.db.lock().unwrap();
        conn.execute("INSERT INTO roots VALUES('root','root','/root','[]',0)", [])
            .unwrap();
        seed_entry(&conn, "a", "root", "parent/ＡＢＣ.zip", "stored");
        conn.execute(
            "UPDATE versions SET eh_title='猫 EN',eh_title_jpn='猫の本' WHERE book_id='a'",
            [],
        )
        .unwrap();
        conn.execute(
            "UPDATE books SET open_count=4,last_opened_at=10,created_at=1 WHERE id='a'",
            [],
        )
        .unwrap();
        seed_entry(&conn, "b", "root", "other/同人作品.zip", "同人作品");
        conn.execute(
            "UPDATE versions SET eh_title='English',eh_title_jpn='' WHERE book_id='b'",
            [],
        )
        .unwrap();
        conn.execute(
            "UPDATE books SET open_count=4,created_at=1 WHERE id='b'",
            [],
        )
        .unwrap();
        seed_entry(&conn, "c", "root", "artist/under_%'\".zip", "ｶﾞ作品");
        conn.execute(
            "UPDATE books SET open_count=9,last_opened_at=20,created_at=3 WHERE id='c'",
            [],
        )
        .unwrap();
        conn.execute("INSERT INTO version_tags VALUES('a','artist:alice'),('a','female:sole female'),('b','artist:alice'),('b','uploader:mixedcase'),('c','artist:bob')", []).unwrap();
        conn.execute("INSERT INTO book_tags VALUES('a','language:japanese','local'),('a','female:sole female','hidden')", []).unwrap();
    }
    let app = router(state.clone());
    let (status, page) = api(
        app.clone(),
        "GET",
        "/api/entries?sort=title&limit=100",
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let entry_a = page["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|entry| entry["id"] == "a")
        .unwrap();
    assert_eq!(
        entry_a["ehTags"],
        json!(["artist:alice", "female:sole female"])
    );
    assert_eq!(entry_a["localTags"], json!(["language:japanese"]));
    assert_eq!(entry_a["hiddenTags"], json!(["female:sole female"]));
    assert_eq!(
        entry_a["tags"],
        json!(["artist:alice", "language:japanese"])
    );
    let entry_b = page["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|entry| entry["id"] == "b")
        .unwrap();
    assert_eq!(
        entry_b["ehTags"],
        json!(["artist:alice", "uploader:mixedcase"])
    );

    for (q, id) in [
        ("%E7%8C%AB", "a"),
        ("%E5%90%8C%E4%BA%BA", "b"),
        ("ABC", "a"),
        ("%E3%82%AC", "c"),
        ("%E7%8C%AB%20EN", "a"),
        ("English", "b"),
        ("under", "c"),
        ("%5F", "c"),
        ("%25", "c"),
        ("%27", "c"),
        ("%22", "c"),
        ("parent", ""),
    ] {
        let (status, value) = api(app.clone(), "GET", &format!("/api/entries?q={q}"), None).await;
        assert_eq!(status, StatusCode::OK);
        if id.is_empty() {
            assert_eq!(value["total"], 0);
        } else {
            assert_eq!(value["total"], 1, "query {q}");
            assert_eq!(value["entries"][0]["id"], id);
        }
    }
    let (status, value) = api(app.clone(), "GET", "/api/entries?includeTags=artist%3Aalice&includeTags=language%3Ajapanese&excludeTags=female%3Asole%20female", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(value["total"], 1);
    assert_eq!(
        value["entries"][0]["tags"],
        json!(["artist:alice", "language:japanese"])
    );
    let (status, mixed_case_tag) = api(
        app.clone(),
        "GET",
        "/api/entries?includeTags=uploader%3Amixedcase",
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(mixed_case_tag["total"], 1);
    assert_eq!(mixed_case_tag["entries"][0]["id"], "b");
    let (status, value) = api(
        app.clone(),
        "GET",
        "/api/entries?includeTags=female%3Asole%20female",
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(value["total"], 0);
    let (status, value) = api(app.clone(), "GET", "/api/tags", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        value["tags"],
        json!([
            "artist:alice",
            "artist:bob",
            "language:japanese",
            "uploader:mixedcase"
        ])
    );
    let (status, limited_tags) =
        api(app.clone(), "GET", "/api/tags?q=artist%3A&limit=1", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(limited_tags["tags"], json!(["artist:alice"]));
    let (status, empty_query) = api(
        app.clone(),
        "GET",
        "/api/tags?q=artist%3A&q=&limit=50",
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        empty_query["tags"],
        json!([
            "artist:alice",
            "artist:bob",
            "language:japanese",
            "uploader:mixedcase"
        ])
    );
    let (status, detail) = api(app.clone(), "GET", "/api/entries/b", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(detail["effectiveTitle"], "English");
    for (sort, expected) in [
        ("added", vec!["c", "a", "b"]),
        ("title", vec!["b", "c", "a"]),
        ("openCount", vec!["c", "a", "b"]),
        ("lastOpened", vec!["c", "a", "b"]),
    ] {
        let (status, value) = api(
            app.clone(),
            "GET",
            &format!("/api/entries?sort={sort}"),
            None,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let ids = value["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["id"].as_str().unwrap())
            .collect::<Vec<_>>();
        assert_eq!(ids, expected);
    }
    for (sort, expected) in [
        ("added", vec!["a", "b", "c"]),
        ("title", vec!["b", "c", "a"]),
        ("openCount", vec!["a", "b", "c"]),
        ("lastOpened", vec!["a", "c", "b"]),
    ] {
        let (status, value) = api(
            app.clone(),
            "GET",
            &format!("/api/entries?sort={sort}&order=asc"),
            None,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let ids = value["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["id"].as_str().unwrap())
            .collect::<Vec<_>>();
        assert_eq!(ids, expected, "ascending {sort}");
    }
    let (status, value) = api(
        app.clone(),
        "GET",
        "/api/entries?sort=title&order=desc",
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        value["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["id"].as_str().unwrap())
            .collect::<Vec<_>>(),
        vec!["a", "c", "b"]
    );
    let (status, first) = api(
        app.clone(),
        "GET",
        "/api/entries?sort=added&limit=1&offset=0",
        None,
    )
    .await;
    let (status2, second) = api(
        app.clone(),
        "GET",
        "/api/entries?sort=added&limit=1&offset=1",
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(status2, StatusCode::OK);
    assert_eq!(first["total"], 3);
    assert_eq!(first["entries"][0]["id"], "c");
    assert_eq!(second["entries"][0]["id"], "a");
    let (status, _) = api(app.clone(), "GET", "/api/entries?sort=random", None).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = api(app.clone(), "GET", "/api/entries?order=random", None).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = api(app.clone(), "GET", "/api/entries?status=other", None).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, value) = api(
        app.clone(),
        "PATCH",
        "/api/entries/a",
        Some(
            r#"{"customTitle":"  Personal  ","note":"hello","localTags":["New : Tag","NEW:TAG"]}"#,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(value["effectiveTitle"], "Personal");
    assert_eq!(value["note"], "hello");
    assert_eq!(value["localTags"], json!(["new:tag"]));
    assert_eq!(
        value["ehTags"],
        json!(["artist:alice", "female:sole female"])
    );
    assert_eq!(value["hiddenTags"], json!(["female:sole female"]));
    let (status, value) = api(app.clone(), "GET", "/api/entries?q=personal", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(value["total"], 1);
    assert_eq!(value["entries"][0]["id"], "a");
    let (status, value) = api(app.clone(), "GET", "/api/entries?q=%E7%8C%AB", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(value["total"], 1);
    assert_eq!(value["entries"][0]["id"], "a");
    let (status, first_desktop) = api(
        app.clone(),
        "PATCH",
        "/api/entries/a",
        Some(r#"{"note":"Desktop A note"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (status, second_desktop) = api(
        app.clone(),
        "PATCH",
        "/api/entries/a",
        Some(r#"{"customTitle":"Desktop B title"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(first_desktop["note"], "Desktop A note");
    assert_eq!(second_desktop["note"], "Desktop A note");
    assert_eq!(second_desktop["customTitle"], "Desktop B title");
    let (status, preference) = api(
        app.clone(),
        "PUT",
        "/api/settings/eh",
        Some(r#"{"preferOriginalTitle":true}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(preference["preferOriginalTitle"], true);
    let (status, value) = api(
        app.clone(),
        "PATCH",
        "/api/entries/a",
        Some(r#"{"customTitle":" ","localTags":[],"hiddenTags":[]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(value["customTitle"], Value::Null);
    assert_eq!(value["effectiveTitle"], "猫の本");
    assert_eq!(value["ehTitle"], "猫 EN");
    assert_eq!(value["ehDisplayTitle"], "猫の本");
    assert_eq!(value["tags"], json!(["artist:alice", "female:sole female"]));
    let (status, _) = api(
        app.clone(),
        "PATCH",
        "/api/entries/a",
        Some(r#"{"localTags":[":bad"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = api(app, "PATCH", "/api/entries/nope", Some(r#"{"note":"x"}"#)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}
