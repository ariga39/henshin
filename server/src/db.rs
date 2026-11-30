use rusqlite::{Connection, OptionalExtension, functions::FunctionFlags};
use unicode_normalization::UnicodeNormalization;

const SCHEMA_VERSION: i64 = 2;

pub fn normalize_text(value: &str) -> String {
    value.nfkc().collect::<String>().to_lowercase()
}

pub fn initialize(conn: &Connection) -> rusqlite::Result<()> {
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    conn.create_scalar_function(
        "norm_text",
        1,
        FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
        |ctx| {
            Ok(ctx
                .get::<Option<String>>(0)?
                .map_or_else(String::new, |value| normalize_text(&value)))
        },
    )?;
    conn.create_scalar_function(
        "path_basename",
        1,
        FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
        |ctx| {
            Ok(ctx
                .get::<Option<String>>(0)?
                .and_then(|value| value.rsplit('/').next().map(str::to_owned))
                .unwrap_or_default())
        },
    )?;
    conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
        CREATE TABLE IF NOT EXISTS roots (id TEXT PRIMARY KEY, label TEXT NOT NULL, server_path TEXT NOT NULL UNIQUE, exclusions_json TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL);")?;
    let user_version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    if user_version >= SCHEMA_VERSION {
        return Ok(());
    }
    let entry_type: Option<String> = conn
        .query_row(
            "SELECT type FROM sqlite_master WHERE name='entries'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    match entry_type.as_deref() {
        Some("table") => migrate_legacy(conn)?,
        Some("view") => migrate_current(conn)?,
        None => {
            let tx = conn.unchecked_transaction()?;
            create_current_schema(&tx)?;
            tx.execute_batch("PRAGMA user_version = 2;")?;
            return tx.commit();
        }
        _ => return Err(rusqlite::Error::InvalidQuery),
    };
    normalize_tags_once(conn)?;
    conn.execute_batch("PRAGMA user_version = 2;")
}

fn normalize_tags_once(conn: &Connection) -> rusqlite::Result<()> {
    let user_version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    if user_version >= 1 {
        return Ok(());
    }
    let tx = conn.unchecked_transaction()?;
    tx.execute_batch("CREATE TEMP TABLE normalized_version_tags(version_id TEXT NOT NULL,tag TEXT NOT NULL,PRIMARY KEY(version_id,tag));
        INSERT OR IGNORE INTO normalized_version_tags SELECT version_id,norm_text(tag) FROM version_tags;
        DELETE FROM version_tags;
        INSERT INTO version_tags SELECT version_id,tag FROM normalized_version_tags;
        DROP TABLE normalized_version_tags;
        CREATE TEMP TABLE normalized_book_tags(book_id TEXT NOT NULL,tag TEXT NOT NULL,origin TEXT NOT NULL,PRIMARY KEY(book_id,tag,origin));
        INSERT OR IGNORE INTO normalized_book_tags SELECT book_id,norm_text(tag),origin FROM book_tags;
        DELETE FROM book_tags;
        INSERT INTO book_tags SELECT book_id,tag,origin FROM normalized_book_tags;
        DROP TABLE normalized_book_tags;
        PRAGMA user_version = 1;")?;
    tx.commit()
}

fn create_current_schema(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch("CREATE TABLE books (
            id TEXT PRIMARY KEY,
            custom_title TEXT,
            note TEXT NOT NULL DEFAULT '',
            open_count INTEGER NOT NULL DEFAULT 0,
            last_opened_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );
        CREATE TABLE versions (
            id TEXT PRIMARY KEY,
            book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
            root_id TEXT NOT NULL REFERENCES roots(id) ON DELETE CASCADE,
            relative_path TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','missing')),
            title TEXT NOT NULL,
            page_count INTEGER NOT NULL DEFAULT 0,
            file_size INTEGER,
            file_mtime INTEGER,
            file_sha256 TEXT,
            cover_key TEXT,
            cover_sha1 TEXT,
            cover_hash_version INTEGER NOT NULL DEFAULT 0,
            index_error TEXT,
            eh_gid TEXT,
            eh_token TEXT,
            eh_domain TEXT,
            eh_bind_source TEXT CHECK(eh_bind_source IN ('auto','manual')),
            eh_title TEXT,
            eh_title_jpn TEXT,
            eh_refreshed_at INTEGER,
            eh_error TEXT,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            UNIQUE(root_id, relative_path)
        );
        CREATE INDEX idx_versions_book ON versions(book_id);
        CREATE INDEX idx_versions_cover ON versions(cover_key,status);
        CREATE TABLE book_tags (
            book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
            tag TEXT NOT NULL,
            origin TEXT NOT NULL CHECK(origin IN ('local','hidden')),
            PRIMARY KEY(book_id,tag,origin)
        );
        CREATE INDEX idx_book_tags_tag ON book_tags(tag,origin,book_id);
        CREATE TABLE version_tags (
            version_id TEXT NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
            tag TEXT NOT NULL,
            PRIMARY KEY(version_id,tag)
        );
        CREATE INDEX idx_version_tags_tag ON version_tags(tag,version_id);
        CREATE TABLE open_events (
            id TEXT PRIMARY KEY,
            book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
            version_id TEXT NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
            opened_at INTEGER NOT NULL
        );
        CREATE INDEX idx_open_events_book ON open_events(book_id,opened_at DESC);
        CREATE VIEW entries AS
            SELECT b.id,v.root_id,v.relative_path,CASE WHEN EXISTS(SELECT 1 FROM versions available WHERE available.book_id=b.id AND available.status='active') THEN 'active' ELSE 'missing' END AS status,v.title,b.custom_title,b.note,v.page_count,v.file_size,v.file_mtime,v.file_sha256,v.cover_key,v.cover_sha1,v.cover_hash_version,v.eh_gid,v.eh_token,v.eh_domain,v.eh_bind_source,v.eh_title,v.eh_title_jpn,v.eh_refreshed_at,v.eh_error,b.open_count,b.last_opened_at,b.created_at,MAX(b.updated_at,v.updated_at) AS updated_at,COALESCE(v.index_error,(SELECT bad.index_error FROM versions bad WHERE bad.book_id=b.id AND bad.status='active' AND bad.index_error IS NOT NULL ORDER BY bad.created_at,bad.id LIMIT 1)) AS index_error
            FROM books b JOIN versions v ON v.id=(SELECT first.id FROM versions first WHERE first.book_id=b.id ORDER BY (first.status='active') DESC,first.created_at,first.id LIMIT 1);
        CREATE VIEW entry_tags AS
            SELECT b.id AS entry_id,bt.tag,bt.origin FROM book_tags bt JOIN books b ON b.id=bt.book_id
            UNION ALL
            SELECT v.book_id AS entry_id,vt.tag,'eh' AS origin FROM version_tags vt JOIN versions v ON v.id=vt.version_id;")
}

fn migrate_current(conn: &Connection) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    if !table_has_column(&tx, "versions", "file_sha256")? {
        tx.execute("ALTER TABLE versions ADD COLUMN file_sha256 TEXT", [])?;
    }
    if !table_has_column(&tx, "versions", "index_error")? {
        tx.execute("ALTER TABLE versions ADD COLUMN index_error TEXT", [])?;
    }
    tx.execute_batch("DROP VIEW entries;
        CREATE VIEW entries AS
            SELECT b.id,v.root_id,v.relative_path,CASE WHEN EXISTS(SELECT 1 FROM versions available WHERE available.book_id=b.id AND available.status='active') THEN 'active' ELSE 'missing' END AS status,v.title,b.custom_title,b.note,v.page_count,v.file_size,v.file_mtime,v.file_sha256,v.cover_key,v.cover_sha1,v.cover_hash_version,v.eh_gid,v.eh_token,v.eh_domain,v.eh_bind_source,v.eh_title,v.eh_title_jpn,v.eh_refreshed_at,v.eh_error,b.open_count,b.last_opened_at,b.created_at,MAX(b.updated_at,v.updated_at) AS updated_at,COALESCE(v.index_error,(SELECT bad.index_error FROM versions bad WHERE bad.book_id=b.id AND bad.status='active' AND bad.index_error IS NOT NULL ORDER BY bad.created_at,bad.id LIMIT 1)) AS index_error
            FROM books b JOIN versions v ON v.id=(SELECT first.id FROM versions first WHERE first.book_id=b.id ORDER BY (first.status='active') DESC,first.created_at,first.id LIMIT 1);")?;
    tx.commit()
}

fn migrate_legacy(conn: &Connection) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    if !table_has_column(&tx, "entries", "cover_hash_version")? {
        tx.execute(
            "ALTER TABLE entries ADD COLUMN cover_hash_version INTEGER NOT NULL DEFAULT 0",
            [],
        )?;
    }
    if !table_has_column(&tx, "entries", "eh_bind_source")? {
        tx.execute("ALTER TABLE entries ADD COLUMN eh_bind_source TEXT CHECK(eh_bind_source IN ('auto','manual'))", [])?;
        tx.execute(
            "UPDATE entries SET eh_bind_source='manual' WHERE eh_gid IS NOT NULL",
            [],
        )?;
    }
    tx.execute_batch(
        "ALTER TABLE entries RENAME TO legacy_entries;
        ALTER TABLE entry_tags RENAME TO legacy_entry_tags;
        ALTER TABLE open_events RENAME TO legacy_open_events;
        DROP INDEX IF EXISTS idx_entry_tags_tag;
        DROP INDEX IF EXISTS idx_open_events_entry;",
    )?;
    create_current_schema(&tx)?;
    tx.execute_batch("INSERT INTO books(id,custom_title,note,open_count,last_opened_at,created_at,updated_at)
            SELECT id,custom_title,note,open_count,last_opened_at,created_at,updated_at FROM legacy_entries;
        INSERT INTO versions(id,book_id,root_id,relative_path,status,title,page_count,file_size,file_mtime,cover_key,cover_sha1,cover_hash_version,eh_gid,eh_token,eh_domain,eh_bind_source,eh_title,eh_title_jpn,eh_refreshed_at,eh_error,created_at,updated_at)
            SELECT id,id,root_id,relative_path,status,title,page_count,file_size,file_mtime,cover_key,cover_sha1,cover_hash_version,eh_gid,eh_token,eh_domain,eh_bind_source,eh_title,eh_title_jpn,eh_refreshed_at,eh_error,created_at,updated_at FROM legacy_entries;
        INSERT INTO book_tags(book_id,tag,origin)
            SELECT entry_id,tag,origin FROM legacy_entry_tags WHERE origin IN ('local','hidden');
        INSERT INTO version_tags(version_id,tag)
            SELECT entry_id,tag FROM legacy_entry_tags WHERE origin='eh';
        INSERT INTO open_events(id,book_id,version_id,opened_at) SELECT id,entry_id,entry_id,opened_at FROM legacy_open_events;
        DROP TABLE legacy_open_events;
        DROP TABLE legacy_entry_tags;
        DROP TABLE legacy_entries;")?;
    tx.commit()
}

fn table_has_column(conn: &Connection, table: &str, column: &str) -> rusqlite::Result<bool> {
    let mut statement = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let columns = statement.query_map([], |row| row.get::<_, String>(1))?;
    Ok(columns
        .collect::<rusqlite::Result<Vec<_>>>()?
        .iter()
        .any(|name| name == column))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn legacy_connection() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE roots(id TEXT PRIMARY KEY,label TEXT NOT NULL,server_path TEXT NOT NULL,exclusions_json TEXT NOT NULL,created_at INTEGER NOT NULL);
            INSERT INTO roots VALUES('root','Library','/library','[]',1);
            CREATE TABLE entries(id TEXT PRIMARY KEY,root_id TEXT NOT NULL,relative_path TEXT NOT NULL,status TEXT NOT NULL,title TEXT NOT NULL,custom_title TEXT,note TEXT NOT NULL,page_count INTEGER NOT NULL,file_size INTEGER,file_mtime INTEGER,cover_key TEXT,cover_sha1 TEXT,cover_hash_version INTEGER NOT NULL DEFAULT 0,eh_gid TEXT,eh_token TEXT,eh_domain TEXT,eh_bind_source TEXT,eh_title TEXT,eh_title_jpn TEXT,eh_refreshed_at INTEGER,eh_error TEXT,open_count INTEGER NOT NULL,last_opened_at INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,UNIQUE(root_id,relative_path));
            CREATE TABLE entry_tags(entry_id TEXT NOT NULL,tag TEXT NOT NULL,origin TEXT NOT NULL,PRIMARY KEY(entry_id,tag,origin));
            CREATE INDEX idx_entry_tags_tag ON entry_tags(tag,origin,entry_id);
            CREATE TABLE open_events(id TEXT PRIMARY KEY,entry_id TEXT NOT NULL,opened_at INTEGER NOT NULL);
            CREATE INDEX idx_open_events_entry ON open_events(entry_id,opened_at DESC);
            INSERT INTO entries VALUES('active','root','a.zip','active','A','Edited','note',12,123,456,'active.jpg','abc',1,'7','token','e-hentai.org','auto','EH title','日文',789,NULL,3,700,1,800),('missing','root','gone.zip','missing','Gone',NULL,'lost',4,55,66,'missing.jpg','def',1,'8','token2','exhentai.org','manual','Old title','旧',790,'oops',2,600,2,801);
            INSERT INTO entry_tags VALUES('active','artist:a','eh'),('active','local:x','local'),('missing','hidden:y','hidden');
            INSERT INTO open_events VALUES('event-a','active',700),('event-m','missing',600);").unwrap();
        conn
    }

    #[test]
    fn legacy_catalog_migrates_atomically_and_second_startup_is_stable() {
        let conn = legacy_connection();
        initialize(&conn).unwrap();
        initialize(&conn).unwrap();
        let rows = conn.prepare("SELECT id,status,custom_title,note,cover_key,eh_gid,eh_bind_source,open_count FROM entries ORDER BY id").unwrap()
            .query_map([], |r| Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,Option<String>>(2)?,r.get::<_,String>(3)?,r.get::<_,Option<String>>(4)?,r.get::<_,Option<String>>(5)?,r.get::<_,Option<String>>(6)?,r.get::<_,i64>(7)?))).unwrap().collect::<rusqlite::Result<Vec<_>>>().unwrap();
        assert_eq!(
            rows[0],
            (
                "active".into(),
                "active".into(),
                Some("Edited".into()),
                "note".into(),
                Some("active.jpg".into()),
                Some("7".into()),
                Some("auto".into()),
                3
            )
        );
        assert_eq!(rows[1].0, "missing");
        assert_eq!(
            conn.query_row("SELECT count(*) FROM open_events", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            2
        );
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM version_tags WHERE version_id='active'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            1
        );
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM book_tags WHERE book_id='active'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            1
        );
        assert_eq!(
            conn.query_row("SELECT count(*) FROM sqlite_master WHERE type='index' AND name='idx_open_events_book'", [], |r| r.get::<_,i64>(0)).unwrap(),
            1
        );
        assert_eq!(
            conn.query_row("SELECT count(*) FROM sqlite_master WHERE type='index' AND name='idx_open_events_entry'", [], |r| r.get::<_,i64>(0)).unwrap(),
            0
        );
        conn.execute("INSERT INTO versions(id,book_id,root_id,relative_path,status,title,created_at,updated_at) VALUES('active-v2','active','root','a-second.zip','active','Second file',4,4)", []).unwrap();
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM versions WHERE book_id='active'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            2
        );
    }

    #[test]
    fn tag_normalization_handles_current_legacy_and_repeat_startup() {
        let conn = Connection::open_in_memory().unwrap();
        initialize(&conn).unwrap();
        conn.execute(
            "INSERT INTO roots VALUES('root','Library','/library','[]',1)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO books(id,created_at,updated_at) VALUES('book',0,0)",
            [],
        )
        .unwrap();
        conn.execute("INSERT INTO versions(id,book_id,root_id,relative_path,title,created_at,updated_at) VALUES('book','book','root','book.zip','Book',0,0)", []).unwrap();
        conn.execute(
            "INSERT INTO version_tags VALUES('book','Artist:Ａ'),('book','artist:a')",
            [],
        )
        .unwrap();
        conn.execute("INSERT INTO book_tags VALUES('book','Artist:A','local'),('book','artist:Ａ','local'),('book','Ａrtist:a','hidden')", []).unwrap();
        conn.execute_batch("PRAGMA user_version = 0;").unwrap();

        initialize(&conn).unwrap();
        initialize(&conn).unwrap();

        assert_eq!(
            conn.query_row("SELECT tag FROM version_tags", [], |row| row
                .get::<_, String>(0))
                .unwrap(),
            "artist:a"
        );
        assert_eq!(conn.query_row("SELECT group_concat(origin, ',') FROM (SELECT origin FROM book_tags WHERE tag='artist:a' ORDER BY origin)", [], |row| row.get::<_, String>(0)).unwrap(), "hidden,local");
        assert_eq!(
            conn.query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0))
                .unwrap(),
            2
        );
    }

    #[test]
    fn legacy_tag_migration_normalizes_collisions_without_losing_origins() {
        let conn = legacy_connection();
        conn.execute("INSERT INTO entry_tags VALUES('active','ARTIST:A','eh'),('active','Artist:Ａ','hidden'),('active','artist:a','local')", []).unwrap();

        initialize(&conn).unwrap();

        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM version_tags WHERE version_id='active' AND tag='artist:a'",
                [],
                |row| row.get::<_, i64>(0)
            )
            .unwrap(),
            1
        );
        assert_eq!(conn.query_row("SELECT group_concat(origin, ',') FROM (SELECT origin FROM book_tags WHERE book_id='active' AND tag='artist:a' ORDER BY origin)", [], |row| row.get::<_, String>(0)).unwrap(), "hidden,local");
        assert_eq!(
            conn.query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0))
                .unwrap(),
            2
        );
    }

    #[test]
    fn tag_marker_rolls_back_with_failed_normalization() {
        let conn = Connection::open_in_memory().unwrap();
        initialize(&conn).unwrap();
        conn.execute(
            "INSERT INTO roots VALUES('root','Library','/library','[]',1)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO books(id,created_at,updated_at) VALUES('book',0,0)",
            [],
        )
        .unwrap();
        conn.execute("INSERT INTO versions(id,book_id,root_id,relative_path,title,created_at,updated_at) VALUES('book','book','root','book.zip','Book',0,0)", []).unwrap();
        conn.execute("INSERT INTO version_tags VALUES('book','Artist:Ａ')", [])
            .unwrap();
        conn.execute_batch("PRAGMA user_version = 0;
            CREATE TRIGGER reject_normalized_tag BEFORE INSERT ON version_tags WHEN NEW.tag='artist:a' BEGIN SELECT RAISE(ABORT,'rewrite rejected'); END;").unwrap();

        assert!(initialize(&conn).is_err());
        assert_eq!(
            conn.query_row("SELECT tag FROM version_tags", [], |row| row
                .get::<_, String>(0))
                .unwrap(),
            "Artist:Ａ"
        );
        assert_eq!(
            conn.query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0))
                .unwrap(),
            0
        );
    }

    #[test]
    fn failed_split_migration_rolls_back_to_legacy_schema() {
        let conn = legacy_connection();
        // An orphan legacy event fails the destination foreign key after table renames.
        conn.execute(
            "INSERT INTO open_events VALUES('event-orphan','no-book',22)",
            [],
        )
        .unwrap();
        assert!(initialize(&conn).is_err());
        let entry_type: String = conn
            .query_row(
                "SELECT type FROM sqlite_master WHERE name='entries'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(entry_type, "table");
        assert_eq!(
            conn.query_row("SELECT count(*) FROM entries", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            2
        );
        assert_eq!(
            conn.query_row("SELECT count(*) FROM sqlite_master WHERE type='index' AND name='idx_open_events_entry'", [], |r| r.get::<_,i64>(0)).unwrap(),
            1
        );
        conn.execute("DELETE FROM open_events WHERE id='event-orphan'", [])
            .unwrap();
        initialize(&conn).unwrap();
        assert_eq!(
            conn.query_row("SELECT count(*) FROM entries", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            2
        );
    }

    #[test]
    fn fresh_database_creates_normalized_tables_without_legacy_table() {
        let conn = Connection::open_in_memory().unwrap();
        initialize(&conn).unwrap();
        let kind: String = conn
            .query_row(
                "SELECT type FROM sqlite_master WHERE name='entries'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(kind, "view");
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM pragma_table_info('versions') WHERE name='cover_key'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            1
        );
    }

    #[test]
    fn database_from_split_schema_migrates_file_fingerprint_column() {
        let conn = Connection::open_in_memory().unwrap();
        initialize(&conn).unwrap();
        conn.execute_batch("DROP VIEW entries;
            ALTER TABLE versions DROP COLUMN file_sha256;
            ALTER TABLE versions DROP COLUMN index_error;
            CREATE VIEW entries AS
                SELECT b.id,v.root_id,v.relative_path,v.status,v.title,b.custom_title,b.note,v.page_count,v.file_size,v.file_mtime,v.cover_key,v.cover_sha1,v.cover_hash_version,v.eh_gid,v.eh_token,v.eh_domain,v.eh_bind_source,v.eh_title,v.eh_title_jpn,v.eh_refreshed_at,v.eh_error,b.open_count,b.last_opened_at,b.created_at,MAX(b.updated_at,v.updated_at) AS updated_at
                FROM books b JOIN versions v ON v.book_id=b.id;
            PRAGMA user_version = 1;").unwrap();
        conn.execute(
            "INSERT INTO roots VALUES('root','Library','/library','[]',0)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO books(id,created_at,updated_at) VALUES('book',0,0)",
            [],
        )
        .unwrap();
        conn.execute("INSERT INTO versions(id,book_id,root_id,relative_path,status,title,created_at,updated_at) VALUES('original','book','root','original.zip','missing','Original',1,1),('active','book','root','active.zip','active','Active',2,2)", []).unwrap();
        assert_eq!(
            conn.query_row("SELECT count(*) FROM entries WHERE id='book'", [], |row| {
                row.get::<_, i64>(0)
            })
            .unwrap(),
            2
        );
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM pragma_table_info('versions') WHERE name='file_sha256'",
                [],
                |row| row.get::<_, i64>(0)
            )
            .unwrap(),
            0
        );
        initialize(&conn).unwrap();
        initialize(&conn).unwrap();
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM pragma_table_info('versions') WHERE name='file_sha256'",
                [],
                |row| row.get::<_, i64>(0)
            )
            .unwrap(),
            1
        );
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM pragma_table_info('versions') WHERE name='index_error'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            1
        );
        conn.prepare("SELECT file_sha256 FROM entries").unwrap();
        let (relative_path, status): (String, String) = conn
            .query_row(
                "SELECT relative_path,status FROM entries WHERE id='book'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(relative_path, "active.zip");
        assert_eq!(status, "active");
        assert_eq!(
            conn.query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0))
                .unwrap(),
            2
        );
    }

    #[test]
    fn current_schema_version_skips_schema_inspection_on_restart() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("schema.db");
        let first_schema_version = {
            let conn = Connection::open(&path).unwrap();
            initialize(&conn).unwrap();
            assert_eq!(
                conn.query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0))
                    .unwrap(),
                SCHEMA_VERSION
            );
            conn.query_row("PRAGMA schema_version", [], |row| row.get::<_, i64>(0))
                .unwrap()
        };

        let conn = Connection::open(path).unwrap();
        initialize(&conn).unwrap();
        assert_eq!(
            conn.query_row("PRAGMA schema_version", [], |row| row.get::<_, i64>(0))
                .unwrap(),
            first_schema_version
        );
        assert_eq!(
            conn.query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0))
                .unwrap(),
            SCHEMA_VERSION
        );
    }
}
