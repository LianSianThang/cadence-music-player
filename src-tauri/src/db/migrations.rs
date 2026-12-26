use rusqlite::{params, Connection};
use std::time::{SystemTime, UNIX_EPOCH};

pub fn now_unix_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn run_migrations(conn: &mut Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        PRAGMA busy_timeout = 5000;

        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            applied_at INTEGER NOT NULL
        );
        ",
    )?;

    let current_version: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
            [],
            |row| row.get(0),
        )
        .unwrap_or(0);

    if current_version < 1 {
        let tx = conn.transaction()?;
        tx.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS music_folders (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                path TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                added_at INTEGER NOT NULL,
                last_scanned_at INTEGER
            );

            CREATE TABLE IF NOT EXISTS artists (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                artwork_hash TEXT
            );

            CREATE TABLE IF NOT EXISTS albums (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
                year INTEGER,
                artwork_hash TEXT,
                UNIQUE(title, artist_id)
            );

            CREATE TABLE IF NOT EXISTS songs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                folder_id INTEGER NOT NULL REFERENCES music_folders(id) ON DELETE CASCADE,
                file_path TEXT NOT NULL UNIQUE,
                relative_dir TEXT NOT NULL DEFAULT '',
                file_name TEXT NOT NULL,
                format TEXT NOT NULL,
                title TEXT NOT NULL,
                artist TEXT NOT NULL,
                album TEXT NOT NULL,
                album_artist TEXT NOT NULL DEFAULT '',
                artist_id INTEGER REFERENCES artists(id) ON DELETE SET NULL,
                album_id INTEGER REFERENCES albums(id) ON DELETE SET NULL,
                track_number INTEGER,
                disc_number INTEGER,
                year INTEGER,
                genre TEXT,
                duration_ms INTEGER NOT NULL DEFAULT 0,
                bitrate_kbps INTEGER,
                sample_rate INTEGER,
                channels INTEGER,
                file_size INTEGER NOT NULL DEFAULT 0,
                modified_time INTEGER NOT NULL DEFAULT 0,
                artwork_hash TEXT,
                status TEXT NOT NULL DEFAULT 'ok',
                status_detail TEXT,
                play_count INTEGER NOT NULL DEFAULT 0,
                last_played_at INTEGER,
                date_added INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS playlists (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                description TEXT,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS playlist_songs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
                song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
                position INTEGER NOT NULL,
                added_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS eq_presets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                is_builtin INTEGER NOT NULL DEFAULT 0,
                mode TEXT NOT NULL DEFAULT '10band',
                preamp REAL NOT NULL DEFAULT 0.0,
                bands_json TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS playback_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
                played_at INTEGER NOT NULL,
                duration_listened_ms INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_songs_folder_dir ON songs(folder_id, relative_dir);
            CREATE INDEX IF NOT EXISTS idx_songs_artist ON songs(artist_id);
            CREATE INDEX IF NOT EXISTS idx_songs_album ON songs(album_id);
            CREATE INDEX IF NOT EXISTS idx_songs_status ON songs(status);
            CREATE INDEX IF NOT EXISTS idx_songs_last_played ON songs(last_played_at);
            CREATE INDEX IF NOT EXISTS idx_songs_date_added ON songs(date_added);
            CREATE INDEX IF NOT EXISTS idx_playlist_songs_pos ON playlist_songs(playlist_id, position);
            CREATE INDEX IF NOT EXISTS idx_playback_history_time ON playback_history(played_at);
            ",
        )?;

        let now = now_unix_ms();
        let builtin_presets: &[(&str, f32, [f32; 10])] = &[
            ("Flat", 0.0, [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]),
            ("Bass Boost", -2.0, [6.5, 5.5, 4.0, 2.0, 0.5, 0.0, 0.0, 0.0, 0.0, 0.0]),
            ("Bass Reducer", 0.0, [-6.0, -5.0, -3.5, -2.0, -0.5, 0.0, 0.0, 0.0, 0.0, 0.0]),
            ("Treble Boost", -1.5, [0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 2.5, 4.0, 5.5, 6.0]),
            ("Treble Reducer", 0.0, [0.0, 0.0, 0.0, 0.0, 0.0, -1.0, -2.5, -4.0, -5.5, -6.0]),
            ("Vocal", -1.0, [-2.0, -1.5, -0.5, 1.5, 3.5, 4.0, 3.5, 2.0, 0.5, -0.5]),
            ("Rock", -2.0, [4.5, 3.5, 2.0, 0.5, -1.0, -0.5, 1.5, 3.0, 4.0, 4.5]),
            ("Pop", -1.5, [-1.0, 1.0, 3.0, 4.0, 3.0, 0.5, -1.0, -0.5, 1.5, 2.5]),
            ("Classical", -1.0, [3.5, 2.5, 1.5, 0.5, -0.5, -0.5, 0.5, 2.0, 3.0, 3.5]),
            ("Jazz", -1.5, [3.0, 2.0, 1.0, 1.5, -1.0, -1.0, 0.5, 1.5, 2.5, 3.0]),
            ("Electronic", -2.5, [5.5, 4.5, 2.0, 0.0, -1.5, 1.0, 0.5, 2.5, 4.5, 5.0]),
            ("Acoustic", -1.5, [3.5, 2.5, 1.0, 0.5, 1.5, 1.5, 2.5, 3.0, 2.5, 1.5]),
        ];

        for (name, preamp, bands) in builtin_presets {
            let bands_json = serde_json::to_string(bands).unwrap_or_else(|_| "[0,0,0,0,0,0,0,0,0,0]".to_string());
            tx.execute(
                "INSERT OR IGNORE INTO eq_presets (name, is_builtin, mode, preamp, bands_json, created_at, updated_at)
                 VALUES (?1, 1, '10band', ?2, ?3, ?4, ?4)",
                params![name, preamp, bands_json, now],
            )?;
        }

        tx.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (1, ?1)",
            params![now],
        )?;
        tx.commit()?;
    }

    if current_version < 2 {
        let tx = conn.unchecked_transaction()?;
        let now = now_unix_ms();
        let bands: [f32; 10] = [5.5, 4.5, 1.5, 2.5, -1.0, -1.0, 1.5, -0.5, 2.0, 3.0];
        let bands_json = serde_json::to_string(&bands)
            .unwrap_or_else(|_| "[5.5,4.5,1.5,2.5,-1.0,-1.0,1.5,-0.5,2.0,3.0]".to_string());
        tx.execute(
            "INSERT OR IGNORE INTO eq_presets (name, is_builtin, mode, preamp, bands_json, created_at, updated_at)
             VALUES (?1, 1, '10band', ?2, ?3, ?4, ?4)",
            params!["Hip-Hop", -2.0_f32, bands_json, now],
        )?;
        tx.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (2, ?1)",
            params![now],
        )?;
        tx.commit()?;
    }

    Ok(())
}
