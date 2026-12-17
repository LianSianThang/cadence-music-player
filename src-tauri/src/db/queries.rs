use crate::db::migrations::now_unix_ms;
use crate::db::models::*;
use rusqlite::{params, Connection, OptionalExtension, Row};
use std::collections::BTreeMap;
use std::path::Path;

pub fn resolve_artwork_path(artwork_dir: &Path, hash: &Option<String>) -> Option<String> {
    hash.as_ref().and_then(|h| {
        if h.is_empty() {
            return None;
        }
        let p = artwork_dir.join(format!("{h}.jpg"));
        if p.exists() {
            Some(p.to_string_lossy().to_string())
        } else {
            None
        }
    })
}

fn map_song_row(row: &Row, artwork_dir: &Path) -> rusqlite::Result<Song> {
    let artwork_hash: Option<String> = row.get(22)?;
    let artwork_path = resolve_artwork_path(artwork_dir, &artwork_hash);
    Ok(Song {
        id: row.get(0)?,
        folder_id: row.get(1)?,
        file_path: row.get(2)?,
        relative_dir: row.get(3)?,
        file_name: row.get(4)?,
        format: row.get(5)?,
        title: row.get(6)?,
        artist: row.get(7)?,
        album: row.get(8)?,
        album_artist: row.get(9)?,
        artist_id: row.get(10)?,
        album_id: row.get(11)?,
        track_number: row.get(12)?,
        disc_number: row.get(13)?,
        year: row.get(14)?,
        genre: row.get(15)?,
        duration_ms: row.get(16)?,
        bitrate_kbps: row.get(17)?,
        sample_rate: row.get(18)?,
        channels: row.get(19)?,
        file_size: row.get(20)?,
        modified_time: row.get(21)?,
        artwork_hash,
        artwork_path,
        status: row.get(23)?,
        status_detail: row.get(24)?,
        play_count: row.get(25)?,
        last_played_at: row.get(26)?,
        date_added: row.get(27)?,
    })
}

const SONG_SELECT_COLS: &str = "
    s.id, s.folder_id, s.file_path, s.relative_dir, s.file_name, s.format,
    s.title, s.artist, s.album, s.album_artist, s.artist_id, s.album_id,
    s.track_number, s.disc_number, s.year, s.genre, s.duration_ms,
    s.bitrate_kbps, s.sample_rate, s.channels, s.file_size, s.modified_time,
    s.artwork_hash, s.status, s.status_detail, s.play_count, s.last_played_at, s.date_added
";

// --- Music Folders ---

pub fn add_music_folder(conn: &Connection, path: &str, name: &str) -> rusqlite::Result<MusicFolder> {
    let now = now_unix_ms();
    conn.execute(
        "INSERT INTO music_folders (path, name, added_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(path) DO UPDATE SET name = excluded.name",
        params![path, name, now],
    )?;
    conn.query_row(
        "SELECT f.id, f.path, f.name, f.added_at, f.last_scanned_at,
                (SELECT COUNT(*) FROM songs s WHERE s.folder_id = f.id)
         FROM music_folders f WHERE f.path = ?1",
        params![path],
        |row| {
            Ok(MusicFolder {
                id: row.get(0)?,
                path: row.get(1)?,
                name: row.get(2)?,
                added_at: row.get(3)?,
                last_scanned_at: row.get(4)?,
                song_count: row.get(5)?,
            })
        },
    )
}

pub fn get_music_folders(conn: &Connection) -> rusqlite::Result<Vec<MusicFolder>> {
    let mut stmt = conn.prepare(
        "SELECT f.id, f.path, f.name, f.added_at, f.last_scanned_at,
                (SELECT COUNT(*) FROM songs s WHERE s.folder_id = f.id)
         FROM music_folders f
         ORDER BY f.added_at ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(MusicFolder {
            id: row.get(0)?,
            path: row.get(1)?,
            name: row.get(2)?,
            added_at: row.get(3)?,
            last_scanned_at: row.get(4)?,
            song_count: row.get(5)?,
        })
    })?;
    rows.collect()
}

pub fn get_music_folder_by_id(conn: &Connection, folder_id: i64) -> rusqlite::Result<Option<MusicFolder>> {
    conn.query_row(
        "SELECT f.id, f.path, f.name, f.added_at, f.last_scanned_at,
                (SELECT COUNT(*) FROM songs s WHERE s.folder_id = f.id)
         FROM music_folders f WHERE f.id = ?1",
        params![folder_id],
        |row| {
            Ok(MusicFolder {
                id: row.get(0)?,
                path: row.get(1)?,
                name: row.get(2)?,
                added_at: row.get(3)?,
                last_scanned_at: row.get(4)?,
                song_count: row.get(5)?,
            })
        },
    )
    .optional()
}

pub fn update_folder_scanned_at(conn: &Connection, folder_id: i64, ts: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE music_folders SET last_scanned_at = ?1 WHERE id = ?2",
        params![ts, folder_id],
    )?;
    Ok(())
}

pub fn remove_music_folder(conn: &Connection, folder_id: i64) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM music_folders WHERE id = ?1", params![folder_id])?;
    prune_orphaned_artists_and_albums(conn)?;
    Ok(())
}

pub fn prune_orphaned_artists_and_albums(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute(
        "DELETE FROM albums WHERE id NOT IN (SELECT DISTINCT album_id FROM songs WHERE album_id IS NOT NULL)",
        [],
    )?;
    conn.execute(
        "DELETE FROM artists WHERE id NOT IN (SELECT DISTINCT artist_id FROM songs WHERE artist_id IS NOT NULL)
         AND id NOT IN (SELECT DISTINCT artist_id FROM albums)",
        [],
    )?;
    Ok(())
}

// --- Artists & Albums helper ---

pub fn ensure_artist_and_album(
    conn: &Connection,
    artist_name: &str,
    album_title: &str,
    year: Option<i64>,
    artwork_hash: Option<&str>,
) -> rusqlite::Result<(i64, i64)> {
    let artist_clean = if artist_name.trim().is_empty() {
        "Unknown Artist"
    } else {
        artist_name.trim()
    };
    let album_clean = if album_title.trim().is_empty() {
        "Unknown Album"
    } else {
        album_title.trim()
    };

    conn.execute(
        "INSERT INTO artists (name, artwork_hash) VALUES (?1, ?2)
         ON CONFLICT(name) DO UPDATE SET artwork_hash = COALESCE(artists.artwork_hash, excluded.artwork_hash)",
        params![artist_clean, artwork_hash],
    )?;
    let artist_id: i64 = conn.query_row(
        "SELECT id FROM artists WHERE name = ?1",
        params![artist_clean],
        |r| r.get(0),
    )?;

    conn.execute(
        "INSERT INTO albums (title, artist_id, year, artwork_hash) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(title, artist_id) DO UPDATE SET
            year = COALESCE(albums.year, excluded.year),
            artwork_hash = COALESCE(albums.artwork_hash, excluded.artwork_hash)",
        params![album_clean, artist_id, year, artwork_hash],
    )?;
    let album_id: i64 = conn.query_row(
        "SELECT id FROM albums WHERE title = ?1 AND artist_id = ?2",
        params![album_clean, artist_id],
        |r| r.get(0),
    )?;

    Ok((artist_id, album_id))
}

pub struct UpsertSongInput<'a> {
    pub folder_id: i64,
    pub file_path: &'a str,
    pub relative_dir: &'a str,
    pub file_name: &'a str,
    pub format: &'a str,
    pub title: &'a str,
    pub artist: &'a str,
    pub album: &'a str,
    pub album_artist: &'a str,
    pub track_number: Option<i64>,
    pub disc_number: Option<i64>,
    pub year: Option<i64>,
    pub genre: Option<&'a str>,
    pub duration_ms: i64,
    pub bitrate_kbps: Option<i64>,
    pub sample_rate: Option<i64>,
    pub channels: Option<i64>,
    pub file_size: i64,
    pub modified_time: i64,
    pub artwork_hash: Option<&'a str>,
    pub status: &'a str,
    pub status_detail: Option<&'a str>,
}

pub fn upsert_song(conn: &Connection, input: &UpsertSongInput<'_>) -> rusqlite::Result<i64> {
    let display_artist = if !input.album_artist.trim().is_empty() {
        input.album_artist.trim()
    } else {
        input.artist.trim()
    };
    let (artist_id, album_id) = ensure_artist_and_album(
        conn,
        display_artist,
        input.album,
        input.year,
        input.artwork_hash,
    )?;
    let now = now_unix_ms();

    conn.execute(
        "INSERT INTO songs (
            folder_id, file_path, relative_dir, file_name, format,
            title, artist, album, album_artist, artist_id, album_id,
            track_number, disc_number, year, genre, duration_ms,
            bitrate_kbps, sample_rate, channels, file_size, modified_time,
            artwork_hash, status, status_detail, date_added
        ) VALUES (
            ?1, ?2, ?3, ?4, ?5,
            ?6, ?7, ?8, ?9, ?10, ?11,
            ?12, ?13, ?14, ?15, ?16,
            ?17, ?18, ?19, ?20, ?21,
            ?22, ?23, ?24, ?25
        )
        ON CONFLICT(file_path) DO UPDATE SET
            folder_id = excluded.folder_id,
            relative_dir = excluded.relative_dir,
            file_name = excluded.file_name,
            format = excluded.format,
            title = excluded.title,
            artist = excluded.artist,
            album = excluded.album,
            album_artist = excluded.album_artist,
            artist_id = excluded.artist_id,
            album_id = excluded.album_id,
            track_number = excluded.track_number,
            disc_number = excluded.disc_number,
            year = excluded.year,
            genre = excluded.genre,
            duration_ms = excluded.duration_ms,
            bitrate_kbps = excluded.bitrate_kbps,
            sample_rate = excluded.sample_rate,
            channels = excluded.channels,
            file_size = excluded.file_size,
            modified_time = excluded.modified_time,
            artwork_hash = excluded.artwork_hash,
            status = excluded.status,
            status_detail = excluded.status_detail",
        params![
            input.folder_id,
            input.file_path,
            input.relative_dir,
            input.file_name,
            input.format,
            input.title,
            input.artist,
            input.album,
            input.album_artist,
            artist_id,
            album_id,
            input.track_number,
            input.disc_number,
            input.year,
            input.genre,
            input.duration_ms,
            input.bitrate_kbps,
            input.sample_rate,
            input.channels,
            input.file_size,
            input.modified_time,
            input.artwork_hash,
            input.status,
            input.status_detail,
            now
        ],
    )?;

    conn.query_row(
        "SELECT id FROM songs WHERE file_path = ?1",
        params![input.file_path],
        |r| r.get(0),
    )
}

#[derive(Debug, Clone)]
pub struct ExistingFileMeta {
    pub id: i64,
    pub file_path: String,
    pub file_name: String,
    pub file_size: i64,
    pub modified_time: i64,
    pub status: String,
}

pub fn get_existing_folder_files(
    conn: &Connection,
    folder_id: i64,
) -> rusqlite::Result<Vec<ExistingFileMeta>> {
    let mut stmt = conn.prepare(
        "SELECT id, file_path, file_name, file_size, modified_time, status
         FROM songs WHERE folder_id = ?1",
    )?;
    let rows = stmt.query_map(params![folder_id], |row| {
        Ok(ExistingFileMeta {
            id: row.get(0)?,
            file_path: row.get(1)?,
            file_name: row.get(2)?,
            file_size: row.get(3)?,
            modified_time: row.get(4)?,
            status: row.get(5)?,
        })
    })?;
    rows.collect()
}

pub fn relocate_song_path(
    conn: &Connection,
    song_id: i64,
    new_path: &str,
    new_relative_dir: &str,
    modified_time: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE songs SET file_path = ?1, relative_dir = ?2, modified_time = ?3, status = 'ok', status_detail = NULL WHERE id = ?4",
        params![new_path, new_relative_dir, modified_time, song_id],
    )?;
    Ok(())
}

pub fn mark_song_status(
    conn: &Connection,
    song_id: i64,
    status: &str,
    detail: Option<&str>,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE songs SET status = ?1, status_detail = ?2 WHERE id = ?3",
        params![status, detail, song_id],
    )?;
    Ok(())
}

pub fn cleanup_missing_songs(conn: &Connection) -> rusqlite::Result<usize> {
    let deleted = conn.execute("DELETE FROM songs WHERE status = 'missing'", [])?;
    prune_orphaned_artists_and_albums(conn)?;
    Ok(deleted)
}

// --- Query Songs ---

pub fn get_song_by_id(
    conn: &Connection,
    song_id: i64,
    artwork_dir: &Path,
) -> rusqlite::Result<Option<Song>> {
    let sql = format!("SELECT {SONG_SELECT_COLS} FROM songs s WHERE s.id = ?1");
    conn.query_row(&sql, params![song_id], |r| map_song_row(r, artwork_dir))
        .optional()
}

pub fn get_songs_by_ids(
    conn: &Connection,
    ids: &[i64],
    artwork_dir: &Path,
) -> rusqlite::Result<Vec<Song>> {
    let mut result = Vec::with_capacity(ids.len());
    for &id in ids {
        if let Some(song) = get_song_by_id(conn, id, artwork_dir)? {
            result.push(song);
        }
    }
    Ok(result)
}

pub fn query_songs(
    conn: &Connection,
    query: &SongQuery,
    artwork_dir: &Path,
) -> rusqlite::Result<Vec<Song>> {
    let mut conditions = Vec::new();
    let mut sql_params: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

    if let Some(search) = &query.search {
        let trimmed = search.trim();
        if !trimmed.is_empty() {
            let pattern = format!("%{}%", trimmed);
            conditions.push("(s.title LIKE ? OR s.artist LIKE ? OR s.album LIKE ? OR s.file_name LIKE ?)");
            sql_params.push(Box::new(pattern.clone()));
            sql_params.push(Box::new(pattern.clone()));
            sql_params.push(Box::new(pattern.clone()));
            sql_params.push(Box::new(pattern));
        }
    }

    if let Some(folder_id) = query.folder_id {
        conditions.push("s.folder_id = ?");
        sql_params.push(Box::new(folder_id));
    }

    if let Some(rel_dir) = &query.relative_dir {
        let include_sub = query.include_subfolders.unwrap_or(true);
        if include_sub {
            if !rel_dir.is_empty() {
                conditions.push("(s.relative_dir = ? OR s.relative_dir LIKE ?)");
                sql_params.push(Box::new(rel_dir.clone()));
                sql_params.push(Box::new(format!("{rel_dir}/%")));
            }
        } else {
            conditions.push("s.relative_dir = ?");
            sql_params.push(Box::new(rel_dir.clone()));
        }
    }

    if let Some(artist_id) = query.artist_id {
        conditions.push("s.artist_id = ?");
        sql_params.push(Box::new(artist_id));
    }

    if let Some(album_id) = query.album_id {
        conditions.push("s.album_id = ?");
        sql_params.push(Box::new(album_id));
    }

    if let Some(status_filter) = &query.status_filter {
        match status_filter.as_str() {
            "ok" => conditions.push("s.status = 'ok'"),
            "issues" => conditions.push("s.status != 'ok'"),
            _ => {}
        }
    }

    let where_clause = if conditions.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", conditions.join(" AND "))
    };

    let dir = match query.sort_dir.as_deref() {
        Some("desc") => "DESC",
        _ => "ASC",
    };

    let order_clause = match query.sort_by.as_deref() {
        Some("artist") => format!("ORDER BY LOWER(s.artist) {dir}, LOWER(s.album) ASC, COALESCE(s.disc_number, 1) ASC, COALESCE(s.track_number, 9999) ASC, LOWER(s.title) ASC"),
        Some("album") => format!("ORDER BY LOWER(s.album) {dir}, COALESCE(s.disc_number, 1) ASC, COALESCE(s.track_number, 9999) ASC, LOWER(s.title) ASC"),
        Some("duration") => format!("ORDER BY s.duration_ms {dir}, LOWER(s.title) ASC"),
        Some("date_added") => format!("ORDER BY s.date_added {dir}, LOWER(s.title) ASC"),
        Some("track_number") => format!("ORDER BY COALESCE(s.disc_number, 1) {dir}, COALESCE(s.track_number, 9999) {dir}, LOWER(s.title) ASC"),
        _ => format!("ORDER BY LOWER(s.title) {dir}, LOWER(s.artist) ASC"),
    };

    let sql = format!("SELECT {SONG_SELECT_COLS} FROM songs s {where_clause} {order_clause}");
    let mut stmt = conn.prepare(&sql)?;
    let refs: Vec<&dyn rusqlite::ToSql> = sql_params.iter().map(|b| b.as_ref()).collect();
    let rows = stmt.query_map(refs.as_slice(), |r| map_song_row(r, artwork_dir))?;
    rows.collect()
}

pub fn get_recently_played(
    conn: &Connection,
    limit: usize,
    artwork_dir: &Path,
) -> rusqlite::Result<Vec<Song>> {
    let sql = format!(
        "SELECT {SONG_SELECT_COLS} FROM songs s
         WHERE s.last_played_at IS NOT NULL AND s.status = 'ok'
         ORDER BY s.last_played_at DESC
         LIMIT ?1"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![limit as i64], |r| map_song_row(r, artwork_dir))?;
    rows.collect()
}

pub fn get_recently_added(
    conn: &Connection,
    limit: usize,
    artwork_dir: &Path,
) -> rusqlite::Result<Vec<Song>> {
    let sql = format!(
        "SELECT {SONG_SELECT_COLS} FROM songs s
         WHERE s.status = 'ok'
         ORDER BY s.date_added DESC, s.id DESC
         LIMIT ?1"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![limit as i64], |r| map_song_row(r, artwork_dir))?;
    rows.collect()
}

pub fn record_song_played(
    conn: &Connection,
    song_id: i64,
    duration_listened_ms: i64,
) -> rusqlite::Result<()> {
    let now = now_unix_ms();
    conn.execute(
        "UPDATE songs SET play_count = play_count + 1, last_played_at = ?1 WHERE id = ?2",
        params![now, song_id],
    )?;
    conn.execute(
        "INSERT INTO playback_history (song_id, played_at, duration_listened_ms) VALUES (?1, ?2, ?3)",
        params![song_id, now, duration_listened_ms],
    )?;
    Ok(())
}

pub fn get_playback_history(
    conn: &Connection,
    limit: usize,
    artwork_dir: &Path,
) -> rusqlite::Result<Vec<PlaybackHistoryEntry>> {
    let sql = format!(
        "SELECT h.id, h.played_at, {SONG_SELECT_COLS}
         FROM playback_history h
         JOIN songs s ON s.id = h.song_id
         ORDER BY h.played_at DESC, h.id DESC
         LIMIT ?1"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![limit as i64], |row| {
        let id: i64 = row.get(0)?;
        let played_at: i64 = row.get(1)?;
        let artwork_hash: Option<String> = row.get(24)?;
        let song = Song {
            id: row.get(2)?,
            folder_id: row.get(3)?,
            file_path: row.get(4)?,
            relative_dir: row.get(5)?,
            file_name: row.get(6)?,
            format: row.get(7)?,
            title: row.get(8)?,
            artist: row.get(9)?,
            album: row.get(10)?,
            album_artist: row.get(11)?,
            artist_id: row.get(12)?,
            album_id: row.get(13)?,
            track_number: row.get(14)?,
            disc_number: row.get(15)?,
            year: row.get(16)?,
            genre: row.get(17)?,
            duration_ms: row.get(18)?,
            bitrate_kbps: row.get(19)?,
            sample_rate: row.get(20)?,
            channels: row.get(21)?,
            file_size: row.get(22)?,
            modified_time: row.get(23)?,
            artwork_hash: artwork_hash.clone(),
            artwork_path: resolve_artwork_path(artwork_dir, &artwork_hash),
            status: row.get(25)?,
            status_detail: row.get(26)?,
            play_count: row.get(27)?,
            last_played_at: row.get(28)?,
            date_added: row.get(29)?,
        };
        Ok(PlaybackHistoryEntry {
            id,
            played_at,
            song,
        })
    })?;
    rows.collect()
}

// --- Artists & Albums ---

pub fn get_artists(conn: &Connection, artwork_dir: &Path) -> rusqlite::Result<Vec<ArtistSummary>> {
    let mut stmt = conn.prepare(
        "SELECT a.id, a.name,
                (SELECT COUNT(*) FROM albums al WHERE al.artist_id = a.id),
                COUNT(s.id),
                COALESCE(SUM(s.duration_ms), 0),
                COALESCE(a.artwork_hash, MAX(s.artwork_hash))
         FROM artists a
         JOIN songs s ON s.artist_id = a.id
         GROUP BY a.id
         HAVING COUNT(s.id) > 0
         ORDER BY LOWER(a.name) ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        let art_hash: Option<String> = row.get(5)?;
        Ok(ArtistSummary {
            id: row.get(0)?,
            name: row.get(1)?,
            album_count: row.get(2)?,
            song_count: row.get(3)?,
            total_duration_ms: row.get(4)?,
            artwork_path: resolve_artwork_path(artwork_dir, &art_hash),
        })
    })?;
    rows.collect()
}

pub fn get_albums(conn: &Connection, artwork_dir: &Path) -> rusqlite::Result<Vec<AlbumSummary>> {
    let mut stmt = conn.prepare(
        "SELECT al.id, al.title, al.artist_id, ar.name, al.year,
                COUNT(s.id),
                COALESCE(SUM(s.duration_ms), 0),
                COALESCE(al.artwork_hash, MAX(s.artwork_hash))
         FROM albums al
         JOIN artists ar ON ar.id = al.artist_id
         JOIN songs s ON s.album_id = al.id
         GROUP BY al.id
         HAVING COUNT(s.id) > 0
         ORDER BY LOWER(al.title) ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        let art_hash: Option<String> = row.get(7)?;
        Ok(AlbumSummary {
            id: row.get(0)?,
            title: row.get(1)?,
            artist_id: row.get(2)?,
            artist_name: row.get(3)?,
            year: row.get(4)?,
            song_count: row.get(5)?,
            total_duration_ms: row.get(6)?,
            artwork_path: resolve_artwork_path(artwork_dir, &art_hash),
        })
    })?;
    rows.collect()
}

// --- Folder Hierarchy Tree ---

pub fn get_folder_tree(conn: &Connection) -> rusqlite::Result<Vec<FolderNode>> {
    let folders = get_music_folders(conn)?;
    let mut stmt = conn.prepare(
        "SELECT folder_id, relative_dir, COUNT(*)
         FROM songs
         GROUP BY folder_id, relative_dir",
    )?;
    let dir_counts: Vec<(i64, String, i64)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    let mut roots = Vec::with_capacity(folders.len());
    for folder in folders {
        let mut counts_map: BTreeMap<String, i64> = BTreeMap::new();
        for (fid, rel, cnt) in &dir_counts {
            if *fid == folder.id {
                counts_map.insert(rel.clone(), *cnt);
            }
        }
        let root_node = build_folder_subtree(&folder, "", &counts_map);
        roots.push(root_node);
    }
    Ok(roots)
}

fn build_folder_subtree(
    folder: &MusicFolder,
    current_rel: &str,
    counts_map: &BTreeMap<String, i64>,
) -> FolderNode {
    let direct_song_count = *counts_map.get(current_rel).unwrap_or(&0);
    let prefix = if current_rel.is_empty() {
        String::new()
    } else {
        format!("{current_rel}/")
    };

    // Find immediate child directory names
    let mut child_names: BTreeMap<String, ()> = BTreeMap::new();
    for rel in counts_map.keys() {
        if let Some(rest) = rel.strip_prefix(&prefix) {
            if !rest.is_empty() {
                let first_seg = rest.split('/').next().unwrap_or("");
                if !first_seg.is_empty() {
                    child_names.insert(first_seg.to_string(), ());
                }
            }
        }
    }

    let mut children = Vec::new();
    let mut total_songs = direct_song_count;
    for child_name in child_names.keys() {
        let child_rel = if current_rel.is_empty() {
            child_name.clone()
        } else {
            format!("{current_rel}/{child_name}")
        };
        let child_node = build_folder_subtree(folder, &child_rel, counts_map);
        total_songs += child_node.song_count;
        children.push(child_node);
    }

    let full_path = if current_rel.is_empty() {
        folder.path.clone()
    } else {
        let mut p = std::path::PathBuf::from(&folder.path);
        for seg in current_rel.split('/') {
            p.push(seg);
        }
        p.to_string_lossy().to_string()
    };

    let name = if current_rel.is_empty() {
        folder.name.clone()
    } else {
        current_rel.rsplit('/').next().unwrap_or(&folder.name).to_string()
    };

    FolderNode {
        folder_id: folder.id,
        name,
        relative_dir: current_rel.to_string(),
        full_path,
        song_count: total_songs,
        direct_song_count,
        children,
    }
}

// --- Library Stats ---

pub fn get_library_stats(conn: &Connection) -> rusqlite::Result<LibraryStats> {
    let (total_songs, playable_songs, issue_songs, total_duration_ms, total_size_bytes): (
        i64,
        i64,
        i64,
        i64,
        i64,
    ) = conn.query_row(
        "SELECT
            COUNT(*),
            COALESCE(SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN status != 'ok' THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN status = 'ok' THEN duration_ms ELSE 0 END), 0),
            COALESCE(SUM(file_size), 0)
         FROM songs",
        [],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
    )?;

    let total_artists: i64 = conn.query_row(
        "SELECT COUNT(DISTINCT artist_id) FROM songs WHERE artist_id IS NOT NULL",
        [],
        |r| r.get(0),
    )?;
    let total_albums: i64 = conn.query_row(
        "SELECT COUNT(DISTINCT album_id) FROM songs WHERE album_id IS NOT NULL",
        [],
        |r| r.get(0),
    )?;
    let total_folders: i64 = conn.query_row("SELECT COUNT(*) FROM music_folders", [], |r| r.get(0))?;
    let total_playlists: i64 = conn.query_row("SELECT COUNT(*) FROM playlists", [], |r| r.get(0))?;

    Ok(LibraryStats {
        total_songs,
        playable_songs,
        issue_songs,
        total_artists,
        total_albums,
        total_folders,
        total_playlists,
        total_duration_ms,
        total_size_bytes,
    })
}

// --- Playlists ---

pub fn get_playlists(conn: &Connection, artwork_dir: &Path) -> rusqlite::Result<Vec<Playlist>> {
    let mut stmt = conn.prepare(
        "SELECT p.id, p.name, p.description, p.created_at, p.updated_at,
                COUNT(ps.id),
                COALESCE(SUM(s.duration_ms), 0),
                (SELECT s2.artwork_hash FROM playlist_songs ps2
                 JOIN songs s2 ON s2.id = ps2.song_id
                 WHERE ps2.playlist_id = p.id AND s2.artwork_hash IS NOT NULL
                 ORDER BY ps2.position ASC LIMIT 1)
         FROM playlists p
         LEFT JOIN playlist_songs ps ON ps.playlist_id = p.id
         LEFT JOIN songs s ON s.id = ps.song_id
         GROUP BY p.id
         ORDER BY p.updated_at DESC",
    )?;
    let rows = stmt.query_map([], |row| {
        let art_hash: Option<String> = row.get(7)?;
        Ok(Playlist {
            id: row.get(0)?,
            name: row.get(1)?,
            description: row.get(2)?,
            created_at: row.get(3)?,
            updated_at: row.get(4)?,
            song_count: row.get(5)?,
            total_duration_ms: row.get(6)?,
            artwork_path: resolve_artwork_path(artwork_dir, &art_hash),
        })
    })?;
    rows.collect()
}

pub fn create_playlist(
    conn: &Connection,
    name: &str,
    description: Option<&str>,
    artwork_dir: &Path,
) -> rusqlite::Result<Playlist> {
    let now = now_unix_ms();
    conn.execute(
        "INSERT INTO playlists (name, description, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)",
        params![name.trim(), description, now],
    )?;
    let id = conn.last_insert_rowid();
    get_playlists(conn, artwork_dir)?
        .into_iter()
        .find(|p| p.id == id)
        .ok_or(rusqlite::Error::QueryReturnedNoRows)
}

pub fn rename_playlist(conn: &Connection, playlist_id: i64, name: &str) -> rusqlite::Result<()> {
    let now = now_unix_ms();
    conn.execute(
        "UPDATE playlists SET name = ?1, updated_at = ?2 WHERE id = ?3",
        params![name.trim(), now, playlist_id],
    )?;
    Ok(())
}

pub fn delete_playlist(conn: &Connection, playlist_id: i64) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM playlists WHERE id = ?1", params![playlist_id])?;
    Ok(())
}

pub fn get_playlist_songs(
    conn: &Connection,
    playlist_id: i64,
    artwork_dir: &Path,
) -> rusqlite::Result<Vec<PlaylistSongItem>> {
    let sql = format!(
        "SELECT ps.id, ps.playlist_id, ps.position, ps.added_at, {SONG_SELECT_COLS}
         FROM playlist_songs ps
         JOIN songs s ON s.id = ps.song_id
         WHERE ps.playlist_id = ?1
         ORDER BY ps.position ASC, ps.id ASC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![playlist_id], |row| {
        let entry_id: i64 = row.get(0)?;
        let pl_id: i64 = row.get(1)?;
        let position: i64 = row.get(2)?;
        let added_at: i64 = row.get(3)?;
        let artwork_hash: Option<String> = row.get(26)?;
        let song = Song {
            id: row.get(4)?,
            folder_id: row.get(5)?,
            file_path: row.get(6)?,
            relative_dir: row.get(7)?,
            file_name: row.get(8)?,
            format: row.get(9)?,
            title: row.get(10)?,
            artist: row.get(11)?,
            album: row.get(12)?,
            album_artist: row.get(13)?,
            artist_id: row.get(14)?,
            album_id: row.get(15)?,
            track_number: row.get(16)?,
            disc_number: row.get(17)?,
            year: row.get(18)?,
            genre: row.get(19)?,
            duration_ms: row.get(20)?,
            bitrate_kbps: row.get(21)?,
            sample_rate: row.get(22)?,
            channels: row.get(23)?,
            file_size: row.get(24)?,
            modified_time: row.get(25)?,
            artwork_hash: artwork_hash.clone(),
            artwork_path: resolve_artwork_path(artwork_dir, &artwork_hash),
            status: row.get(27)?,
            status_detail: row.get(28)?,
            play_count: row.get(29)?,
            last_played_at: row.get(30)?,
            date_added: row.get(31)?,
        };
        Ok(PlaylistSongItem {
            entry_id,
            playlist_id: pl_id,
            position,
            added_at,
            song,
        })
    })?;
    rows.collect()
}

pub fn add_songs_to_playlist(
    conn: &mut Connection,
    playlist_id: i64,
    song_ids: &[i64],
) -> rusqlite::Result<()> {
    let now = now_unix_ms();
    let tx = conn.transaction()?;
    let max_pos: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(position), -1) FROM playlist_songs WHERE playlist_id = ?1",
            params![playlist_id],
            |r| r.get(0),
        )
        .unwrap_or(-1);

    for (idx, song_id) in song_ids.iter().enumerate() {
        tx.execute(
            "INSERT INTO playlist_songs (playlist_id, song_id, position, added_at) VALUES (?1, ?2, ?3, ?4)",
            params![playlist_id, song_id, max_pos + 1 + idx as i64, now],
        )?;
    }
    tx.execute(
        "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
        params![now, playlist_id],
    )?;
    tx.commit()?;
    Ok(())
}

pub fn remove_song_from_playlist(
    conn: &mut Connection,
    playlist_id: i64,
    entry_id: i64,
) -> rusqlite::Result<()> {
    let now = now_unix_ms();
    let tx = conn.transaction()?;
    tx.execute(
        "DELETE FROM playlist_songs WHERE id = ?1 AND playlist_id = ?2",
        params![entry_id, playlist_id],
    )?;
    // Compact positions
    let mut stmt = tx.prepare(
        "SELECT id FROM playlist_songs WHERE playlist_id = ?1 ORDER BY position ASC, id ASC",
    )?;
    let remaining: Vec<i64> = stmt
        .query_map(params![playlist_id], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    drop(stmt);
    for (pos, eid) in remaining.into_iter().enumerate() {
        tx.execute(
            "UPDATE playlist_songs SET position = ?1 WHERE id = ?2",
            params![pos as i64, eid],
        )?;
    }
    tx.execute(
        "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
        params![now, playlist_id],
    )?;
    tx.commit()?;
    Ok(())
}

pub fn reorder_playlist_songs(
    conn: &mut Connection,
    playlist_id: i64,
    ordered_entry_ids: &[i64],
) -> rusqlite::Result<()> {
    let now = now_unix_ms();
    let tx = conn.transaction()?;
    for (idx, entry_id) in ordered_entry_ids.iter().enumerate() {
        tx.execute(
            "UPDATE playlist_songs SET position = ?1 WHERE id = ?2 AND playlist_id = ?3",
            params![idx as i64, entry_id, playlist_id],
        )?;
    }
    tx.execute(
        "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
        params![now, playlist_id],
    )?;
    tx.commit()?;
    Ok(())
}

// --- EQ Presets ---

pub fn get_eq_presets(conn: &Connection) -> rusqlite::Result<Vec<EqPreset>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, is_builtin, mode, preamp, bands_json, created_at, updated_at
         FROM eq_presets
         ORDER BY is_builtin DESC, LOWER(name) ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        let is_builtin_int: i64 = row.get(2)?;
        let bands_json: String = row.get(5)?;
        let bands: Vec<f32> = serde_json::from_str(&bands_json).unwrap_or_else(|_| vec![0.0; 10]);
        Ok(EqPreset {
            id: row.get(0)?,
            name: row.get(1)?,
            is_builtin: is_builtin_int != 0,
            mode: row.get(3)?,
            preamp: row.get(4)?,
            bands,
            created_at: row.get(6)?,
            updated_at: row.get(7)?,
        })
    })?;
    rows.collect()
}

pub fn save_custom_eq_preset(
    conn: &Connection,
    name: &str,
    mode: &str,
    preamp: f32,
    bands: &[f32],
) -> rusqlite::Result<EqPreset> {
    let clean_name = name.trim();
    let existing_builtin: Option<i64> = conn
        .query_row(
            "SELECT is_builtin FROM eq_presets WHERE name = ?1",
            params![clean_name],
            |r| r.get(0),
        )
        .optional()?;
    if existing_builtin == Some(1) {
        return Err(rusqlite::Error::InvalidParameterName(
            "Cannot overwrite a built-in EQ preset".to_string(),
        ));
    }

    let now = now_unix_ms();
    let bands_json = serde_json::to_string(bands).unwrap_or_else(|_| "[]".to_string());
    conn.execute(
        "INSERT INTO eq_presets (name, is_builtin, mode, preamp, bands_json, created_at, updated_at)
         VALUES (?1, 0, ?2, ?3, ?4, ?5, ?5)
         ON CONFLICT(name) DO UPDATE SET
            mode = excluded.mode,
            preamp = excluded.preamp,
            bands_json = excluded.bands_json,
            updated_at = excluded.updated_at",
        params![clean_name, mode, preamp, bands_json, now],
    )?;

    conn.query_row(
        "SELECT id, name, is_builtin, mode, preamp, bands_json, created_at, updated_at
         FROM eq_presets WHERE name = ?1",
        params![clean_name],
        |row| {
            let is_builtin_int: i64 = row.get(2)?;
            let bjson: String = row.get(5)?;
            let b: Vec<f32> = serde_json::from_str(&bjson).unwrap_or_default();
            Ok(EqPreset {
                id: row.get(0)?,
                name: row.get(1)?,
                is_builtin: is_builtin_int != 0,
                mode: row.get(3)?,
                preamp: row.get(4)?,
                bands: b,
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })
        },
    )
}

pub fn rename_custom_eq_preset(conn: &Connection, id: i64, new_name: &str) -> rusqlite::Result<()> {
    let now = now_unix_ms();
    let changed = conn.execute(
        "UPDATE eq_presets SET name = ?1, updated_at = ?2 WHERE id = ?3 AND is_builtin = 0",
        params![new_name.trim(), now, id],
    )?;
    if changed == 0 {
        return Err(rusqlite::Error::QueryReturnedNoRows);
    }
    Ok(())
}

pub fn delete_custom_eq_preset(conn: &Connection, id: i64) -> rusqlite::Result<()> {
    let changed = conn.execute(
        "DELETE FROM eq_presets WHERE id = ?1 AND is_builtin = 0",
        params![id],
    )?;
    if changed == 0 {
        return Err(rusqlite::Error::QueryReturnedNoRows);
    }
    Ok(())
}

// --- Settings & Playback Session ---

pub fn get_app_settings(conn: &Connection) -> rusqlite::Result<AppSettings> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value_json FROM app_settings WHERE key = 'app_settings'",
            [],
            |r| r.get(0),
        )
        .optional()?;
    Ok(raw
        .and_then(|s| serde_json::from_str::<AppSettings>(&s).ok())
        .unwrap_or_default())
}

pub fn save_app_settings(conn: &Connection, settings: &AppSettings) -> rusqlite::Result<()> {
    let json = serde_json::to_string(settings).unwrap_or_else(|_| "{}".to_string());
    conn.execute(
        "INSERT INTO app_settings (key, value_json) VALUES ('app_settings', ?1)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
        params![json],
    )?;
    Ok(())
}

pub fn get_playback_session(conn: &Connection) -> rusqlite::Result<PlaybackSessionState> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value_json FROM app_settings WHERE key = 'playback_session'",
            [],
            |r| r.get(0),
        )
        .optional()?;
    Ok(raw
        .and_then(|s| serde_json::from_str::<PlaybackSessionState>(&s).ok())
        .unwrap_or_default())
}

pub fn save_playback_session(
    conn: &Connection,
    session: &PlaybackSessionState,
) -> rusqlite::Result<()> {
    let json = serde_json::to_string(session).unwrap_or_else(|_| "{}".to_string());
    conn.execute(
        "INSERT INTO app_settings (key, value_json) VALUES ('playback_session', ?1)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
        params![json],
    )?;
    Ok(())
}
