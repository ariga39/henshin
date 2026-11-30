use crate::{db, eh, scanner};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, Weak},
};
use tokio::sync::{Mutex as AsyncMutex, Semaphore};

const MAX_CONCURRENT_COVER_GENERATIONS: usize = 2;

pub struct AppState {
    pub data_dir: PathBuf,
    pub covers_dir: PathBuf,
    pub token: String,
    pub server_id: String,
    pub db: Mutex<Connection>,
    pub scans: Mutex<HashMap<String, scanner::ScanState>>,
    pub scan_gate: Arc<Semaphore>,
    pub cover_generation_gate: Arc<Semaphore>,
    cover_locks: Mutex<HashMap<String, Weak<AsyncMutex<()>>>>,
    #[cfg(test)]
    pub(crate) cover_generation_test_hook: Mutex<Option<CoverGenerationTestHook>>,
    pub eh: eh::EhClient,
    pub eh_settings: Mutex<EhSettings>,
    pub(crate) eh_job: Mutex<Option<crate::api::eh_jobs::EhJobState>>,
    _lock: fs::File,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EhSettings {
    #[serde(default = "default_eh_site")]
    pub site: String,
    #[serde(default)]
    pub cookie_header: Option<String>,
    #[serde(default)]
    pub send_cookies_to_e_hentai: bool,
    #[serde(default)]
    pub language: String,
    #[serde(default)]
    pub use_thumbnails: bool,
    #[serde(default)]
    pub search_gid: bool,
    #[serde(default)]
    pub prefer_original_title: bool,
    #[serde(default)]
    pub additional_tags: bool,
    #[serde(default)]
    pub include_expunged: bool,
    #[serde(default = "default_eh_interval")]
    pub interval: u8,
}

impl Default for EhSettings {
    fn default() -> Self {
        Self {
            site: default_eh_site(),
            cookie_header: None,
            send_cookies_to_e_hentai: false,
            language: String::new(),
            use_thumbnails: false,
            search_gid: false,
            prefer_original_title: false,
            additional_tags: false,
            include_expunged: false,
            interval: default_eh_interval(),
        }
    }
}

pub fn default_eh_site() -> String {
    "e-hentai.org".into()
}

pub fn default_eh_interval() -> u8 {
    4
}

impl AppState {
    pub fn open(
        data_dir: PathBuf,
        supplied_token: Option<String>,
    ) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        fs::create_dir_all(&data_dir)?;
        let data_dir = fs::canonicalize(data_dir)?;
        let lock = acquire_data_dir_lock(&data_dir)?;
        let covers_dir = data_dir.join("covers");
        fs::create_dir_all(&covers_dir)?;
        crate::cover::clean_stale_cover_temps(&covers_dir);
        let token_path = data_dir.join("token");
        let token = if let Some(token) = supplied_token {
            if token.is_empty() {
                return Err("token must not be empty".into());
            }
            if token_path.exists() && fs::read_to_string(&token_path)?.trim_end() != token {
                return Err("configured token differs from persisted token".into());
            }
            if !token_path.exists() {
                write_private(&token_path, token.as_bytes())?;
            }
            token
        } else if token_path.exists() {
            fs::read_to_string(&token_path)?.trim_end().to_owned()
        } else {
            let mut secret = [0; 32];
            rand::fill(&mut secret);
            let token = hex::encode(secret);
            write_private(&token_path, token.as_bytes())?;
            println!("Generated bearer token: {token}");
            token
        };
        let server_id_path = data_dir.join("server-id");
        let server_id = if server_id_path.exists() {
            fs::read_to_string(server_id_path)?.trim().to_owned()
        } else {
            let id = uuid::Uuid::new_v4().to_string();
            fs::write(server_id_path, &id)?;
            id
        };
        let connection = Connection::open(data_dir.join("henshin.sqlite"))?;
        db::initialize(&connection)?;
        let settings_path = data_dir.join("eh-settings.json");
        let eh_settings = if settings_path.exists() {
            serde_json::from_slice(&fs::read(&settings_path)?)?
        } else {
            EhSettings {
                site: default_eh_site(),
                cookie_header: None,
                send_cookies_to_e_hentai: false,
                language: String::new(),
                use_thumbnails: false,
                search_gid: false,
                prefer_original_title: false,
                additional_tags: false,
                include_expunged: false,
                interval: default_eh_interval(),
            }
        };
        Ok(Self {
            data_dir,
            covers_dir,
            token,
            server_id,
            db: Mutex::new(connection),
            scans: Mutex::new(HashMap::new()),
            scan_gate: Arc::new(Semaphore::new(1)),
            cover_generation_gate: Arc::new(Semaphore::new(MAX_CONCURRENT_COVER_GENERATIONS)),
            cover_locks: Mutex::new(HashMap::new()),
            #[cfg(test)]
            cover_generation_test_hook: Mutex::new(None),
            eh: eh::EhClient::new("https://e-hentai.org", "https://api.e-hentai.org/api.php")?,
            eh_settings: Mutex::new(eh_settings),
            eh_job: Mutex::new(None),
            _lock: lock,
        })
    }

    pub fn cover_lock(&self, version_id: &str) -> Arc<AsyncMutex<()>> {
        let mut locks = self.cover_locks.lock().expect("cover lock map poisoned");
        locks.retain(|_, lock| lock.strong_count() > 0);
        if let Some(lock) = locks.get(version_id).and_then(Weak::upgrade) {
            return lock;
        }
        let lock = Arc::new(AsyncMutex::new(()));
        locks.insert(version_id.to_owned(), Arc::downgrade(&lock));
        lock
    }
}

#[cfg(test)]
pub(crate) struct CoverGenerationTestHook {
    pub started: std::sync::mpsc::Sender<()>,
    pub resume: std::sync::mpsc::Receiver<()>,
}

pub fn save_eh_settings(data_dir: &Path, settings: &EhSettings) -> std::io::Result<()> {
    use std::io::Write;
    let path = data_dir.join("eh-settings.json");
    let bytes = serde_json::to_vec(settings).map_err(std::io::Error::other)?;
    let mut temp = tempfile::Builder::new()
        .prefix(".eh-settings-")
        .tempfile_in(data_dir)?;
    temp.as_file_mut().write_all(&bytes)?;
    temp.as_file().sync_all()?;
    temp.persist(path).map(|_| ()).map_err(|error| error.error)
}

pub fn acquire_data_dir_lock(data_dir: &Path) -> std::io::Result<fs::File> {
    let lock = fs::OpenOptions::new()
        .create(true)
        .read(true)
        .write(true)
        .open(data_dir.join("server.lock"))?;
    lock.try_lock()?;
    Ok(lock)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::{ZipWriter, write::SimpleFileOptions};

    fn write_cover_archive(path: &Path) {
        let mut png_bytes = Vec::new();
        image::DynamicImage::ImageRgb8(image::ImageBuffer::from_pixel(
            2,
            2,
            image::Rgb([255, 0, 0]),
        ))
        .write_to(
            &mut std::io::Cursor::new(&mut png_bytes),
            image::ImageFormat::Png,
        )
        .unwrap();
        let file = fs::File::create(path).unwrap();
        let mut zip = ZipWriter::new(file);
        zip.start_file("cover.png", SimpleFileOptions::default())
            .unwrap();
        zip.write_all(&png_bytes).unwrap();
        zip.finish().unwrap();
    }

    #[test]
    fn startup_cleans_stale_cover_temp() {
        let temp = tempfile::tempdir().unwrap();
        let data_dir = temp.path().join("data");
        let covers_dir = data_dir.join("covers");
        fs::create_dir_all(&covers_dir).unwrap();
        let archive_path = temp.path().join("book.zip");
        write_cover_archive(&archive_path);
        let cover = crate::cover::extract(&archive_path, &covers_dir, "book", 123, 456).unwrap();
        let final_path = covers_dir.join(&cover.key);
        let jpeg_bytes = fs::read(&final_path).unwrap();

        let mut abandoned = tempfile::Builder::new()
            .prefix(&format!(".{}.", cover.key))
            .tempfile_in(&covers_dir)
            .unwrap();
        abandoned.write_all(&jpeg_bytes).unwrap();
        abandoned.as_file().sync_all().unwrap();
        let (_file, abandoned_path) = abandoned.keep().unwrap();
        fs::write(covers_dir.join("sentinel.jpg"), &jpeg_bytes).unwrap();
        fs::write(covers_dir.join("notes.txt"), b"leave me").unwrap();

        let state = AppState::open(data_dir, Some("secret".into())).unwrap();

        assert!(!abandoned_path.exists());
        for path in [&final_path, &state.covers_dir.join("sentinel.jpg")] {
            assert!(
                image::ImageReader::open(path)
                    .unwrap()
                    .with_guessed_format()
                    .unwrap()
                    .decode()
                    .is_ok()
            );
        }
        assert_eq!(
            fs::read(state.covers_dir.join("notes.txt")).unwrap(),
            b"leave me"
        );
    }

    #[test]
    fn generated_token_is_a_persisted_256_bit_hex_secret() {
        let temp = tempfile::tempdir().unwrap();
        let data_dir = temp.path().join("data");
        let state = AppState::open(data_dir.clone(), None).unwrap();
        let generated_token = state.token.clone();

        assert_eq!(state.token.len(), 64);
        assert!(
            state
                .token
                .bytes()
                .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
        );
        assert_eq!(
            fs::read_to_string(data_dir.join("token")).unwrap(),
            state.token
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                fs::metadata(data_dir.join("token"))
                    .unwrap()
                    .permissions()
                    .mode()
                    & 0o777,
                0o600
            );
        }
        drop(state);

        let restarted = AppState::open(data_dir, None).unwrap();
        assert_eq!(restarted.token, generated_token);
    }

    #[test]
    fn existing_arbitrary_token_is_reused_unchanged() {
        let temp = tempfile::tempdir().unwrap();
        let data_dir = temp.path().join("data");
        fs::create_dir_all(&data_dir).unwrap();
        let legacy_token = "legacy token / not hex";
        fs::write(data_dir.join("token"), legacy_token).unwrap();

        let state = AppState::open(data_dir, None).unwrap();

        assert_eq!(state.token, legacy_token);
    }

    #[cfg(unix)]
    #[test]
    fn startup_skips_cleanup_when_covers_directory_is_a_symlink() {
        use std::os::unix::fs::symlink;

        let temp = tempfile::tempdir().unwrap();
        let data_dir = temp.path().join("data");
        fs::create_dir_all(&data_dir).unwrap();
        let target_covers_dir = temp.path().join("redirected-covers");
        fs::create_dir(&target_covers_dir).unwrap();
        let covers_dir = data_dir.join("covers");
        symlink(&target_covers_dir, &covers_dir).unwrap();

        let current_temp = target_covers_dir.join(".book-123-456.jpg.A1b2C3");
        let legacy_temp =
            target_covers_dir.join(".book-123-456.jpg.550e8400-e29b-41d4-a716-446655440000.tmp");
        fs::write(&current_temp, b"current writer temp").unwrap();
        fs::write(&legacy_temp, b"legacy writer temp").unwrap();

        let state = AppState::open(data_dir.clone(), Some("secret".into())).unwrap();

        let state_covers_dir = fs::canonicalize(&data_dir).unwrap().join("covers");
        assert_eq!(state.covers_dir, state_covers_dir);
        assert!(
            fs::symlink_metadata(&state.covers_dir)
                .unwrap()
                .file_type()
                .is_symlink()
        );
        assert_eq!(fs::read(current_temp).unwrap(), b"current writer temp");
        assert_eq!(fs::read(legacy_temp).unwrap(), b"legacy writer temp");
    }

    #[test]
    fn data_directory_lock_is_exclusive_for_the_process_lifetime() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("data");
        let first = AppState::open(path.clone(), Some("secret".into())).unwrap();

        let covers_dir = path.join("covers");
        let mut abandoned = tempfile::Builder::new()
            .prefix(".book-123-456.jpg.")
            .tempfile_in(&covers_dir)
            .unwrap();
        abandoned.write_all(b"abandoned writer").unwrap();
        abandoned.as_file().sync_all().unwrap();
        let (_file, abandoned_path) = abandoned.keep().unwrap();

        assert!(AppState::open(path.clone(), Some("secret".into())).is_err());
        assert!(abandoned_path.exists());
        drop(first);
        let second = AppState::open(path, Some("secret".into())).unwrap();
        assert!(!abandoned_path.exists());
        drop(second);
    }

    #[test]
    fn settings_replace_existing_file_and_clean_up_temporary_file() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("eh-settings.json");
        let mut settings = EhSettings::default();
        settings.site = "e-hentai.org".into();
        save_eh_settings(temp.path(), &settings).unwrap();

        settings.site = "exhentai.org".into();
        save_eh_settings(temp.path(), &settings).unwrap();

        let saved: EhSettings = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
        assert_eq!(saved.site, "exhentai.org");
        assert_eq!(fs::read_dir(temp.path()).unwrap().count(), 1);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                fs::metadata(temp.path().join("eh-settings.json"))
                    .unwrap()
                    .permissions()
                    .mode()
                    & 0o777,
                0o600
            );
        }
    }
}

#[cfg(unix)]
fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    use std::os::unix::fs::OpenOptionsExt;
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)?
        .write_all(bytes)
}
#[cfg(not(unix))]
fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)?
        .write_all(bytes)
}
