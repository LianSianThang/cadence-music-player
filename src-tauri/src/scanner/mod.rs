pub mod artwork;
pub mod lyrics;

use crate::db::models::{MusicFolder, ScanProgress};
use crate::db::queries::{
    get_existing_folder_files, mark_song_status, prune_orphaned_artists_and_albums,
    relocate_song_path, update_folder_scanned_at, upsert_song, UpsertSongInput,
};
use crate::db::{migrations::now_unix_ms, Database};
use lofty::config::ParseOptions;
use lofty::picture::PictureType;
use lofty::prelude::*;
use lofty::probe::Probe;
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Instant, UNIX_EPOCH};
use walkdir::WalkDir;

const SUPPORTED_EXTS: &[&str] = &[
    "mp3", "flac", "wav", "m4a", "aac", "ogg", "opus", "wma", "aiff", "aif",
];

const UNSUPPORTED_AUDIO_EXTS: &[&str] = &[
    "ape", "dsf", "dff", "mpc", "mid", "midi", "ra", "rm", "amr", "wv", "tta", "ac3", "dts",
];

pub fn normalize_windows_path(path: &Path) -> String {
    let canonical = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let s = canonical.to_string_lossy().to_string();
    #[cfg(windows)]
    {
        if let Some(stripped) = s.strip_prefix(r"\\?\UNC\") {
            return format!(r"\\{stripped}");
        }
        if let Some(stripped) = s.strip_prefix(r"\\?\") {
            return stripped.to_string();
        }
    }
    s
}

fn compute_relative_dir(root: &Path, file_path: &Path) -> String {
    let parent = match file_path.parent() {
        Some(p) => p,
        None => return String::new(),
    };
    let root_norm = PathBuf::from(normalize_windows_path(root));
    let parent_norm = PathBuf::from(normalize_windows_path(parent));
    match parent_norm.strip_prefix(&root_norm) {
        Ok(rel) => rel
            .components()
            .map(|c| c.as_os_str().to_string_lossy().to_string())
            .collect::<Vec<_>>()
            .join("/"),
        Err(_) => String::new(),
    }
}

fn classify_extension(ext_lower: &str) -> Option<(&'static str, bool)> {
    if SUPPORTED_EXTS.contains(&ext_lower) {
        let fmt = match ext_lower {
            "aif" => "AIFF",
            other => match other {
                "mp3" => "MP3",
                "flac" => "FLAC",
                "wav" => "WAV",
                "m4a" => "M4A",
                "aac" => "AAC",
                "ogg" => "OGG",
                "opus" => "OPUS",
                "wma" => "WMA",
                "aiff" => "AIFF",
                _ => "AUDIO",
            },
        };
        Some((fmt, true))
    } else if UNSUPPORTED_AUDIO_EXTS.contains(&ext_lower) {
        let fmt = match ext_lower {
            "ape" => "APE",
            "dsf" | "dff" => "DSD",
            "mpc" => "MPC",
            "mid" | "midi" => "MIDI",
            "wv" => "WV",
            _ => "UNSUPPORTED",
        };
        Some((fmt, false))
    } else {
        None
    }
}

struct ExtractedMetadata {
    title: String,
    artist: String,
    album: String,
    album_artist: String,
    track_number: Option<i64>,
    disc_number: Option<i64>,
    year: Option<i64>,
    genre: Option<String>,
    duration_ms: i64,
    bitrate_kbps: Option<i64>,
    sample_rate: Option<i64>,
    channels: Option<i64>,
    artwork_hash: Option<String>,
    status: &'static str,
    status_detail: Option<String>,
}

fn fallback_title(path: &Path) -> String {
    path.file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Untitled Track".to_string())
}

fn fallback_album(path: &Path) -> String {
    path.parent()
        .and_then(|p| p.file_name())
        .map(|s| s.to_string_lossy().to_string())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Unknown Album".to_string())
}

fn read_file_metadata(
    path: &Path,
    ext_lower: &str,
    is_supported_ext: bool,
    extract_artwork: bool,
    artwork_dir: &Path,
) -> ExtractedMetadata {
    let default_title = fallback_title(path);
    let default_album = fallback_album(path);

    if !is_supported_ext {
        return ExtractedMetadata {
            title: default_title,
            artist: "Unknown Artist".to_string(),
            album: default_album,
            album_artist: String::new(),
            track_number: None,
            disc_number: None,
            year: None,
            genre: None,
            duration_ms: 0,
            bitrate_kbps: None,
            sample_rate: None,
            channels: None,
            artwork_hash: None,
            status: "unsupported",
            status_detail: Some(format!(
                "Format '.{}' is not supported for playback.",
                ext_lower.to_uppercase()
            )),
        };
    }

    // Read-only probe via lofty
    let probe_res = Probe::open(path).and_then(|p| {
        p.options(ParseOptions::new().read_properties(true).read_tags(true))
            .read()
    });

    match probe_res {
        Ok(tagged_file) => {
            let props = tagged_file.properties();
            let duration_ms = props.duration().as_millis() as i64;
            let bitrate_kbps = props.audio_bitrate().map(|b| b as i64);
            let sample_rate = props.sample_rate().map(|sr| sr as i64);
            let channels = props.channels().map(|c| c as i64);

            let tag = tagged_file.primary_tag().or_else(|| tagged_file.first_tag());

            let title = tag
                .and_then(|t| t.title())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| default_title.clone());
            let artist = tag
                .and_then(|t| t.artist())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Unknown Artist".to_string());
            let album = tag
                .and_then(|t| t.album())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| default_album.clone());
            let album_artist = tag
                .and_then(|t| t.get_string(&ItemKey::AlbumArtist))
                .map(|s| s.trim().to_string())
                .unwrap_or_default();
            let track_number = tag.and_then(|t| t.track()).map(|v| v as i64);
            let disc_number = tag.and_then(|t| t.disk()).map(|v| v as i64);
            let year = tag.and_then(|t| t.year()).map(|v| v as i64);
            let genre = tag
                .and_then(|t| t.genre())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());

            let artwork_hash = if extract_artwork {
                tag.and_then(|t| {
                    let pics = t.pictures();
                    let chosen = pics
                        .iter()
                        .find(|p| p.pic_type() == PictureType::CoverFront)
                        .or_else(|| pics.first());
                    chosen.and_then(|pic| artwork::cache_artwork_bytes(artwork_dir, pic.data()))
                })
            } else {
                None
            };

            ExtractedMetadata {
                title,
                artist,
                album,
                album_artist,
                track_number,
                disc_number,
                year,
                genre,
                duration_ms,
                bitrate_kbps,
                sample_rate,
                channels,
                artwork_hash,
                status: "ok",
                status_detail: None,
            }
        }
        Err(lofty_err) => {
            // Check if file is readable at all and verify with Symphonia fallback probe for WAV/AAC/WMA/etc.
            let can_open = File::open(path).is_ok();
            if !can_open {
                return ExtractedMetadata {
                    title: default_title,
                    artist: "Unknown Artist".to_string(),
                    album: default_album,
                    album_artist: String::new(),
                    track_number: None,
                    disc_number: None,
                    year: None,
                    genre: None,
                    duration_ms: 0,
                    bitrate_kbps: None,
                    sample_rate: None,
                    channels: None,
                    artwork_hash: None,
                    status: "corrupted",
                    status_detail: Some("Unable to open audio file for reading.".to_string()),
                };
            }

            // Try Symphonia probe in case lofty doesn't recognize a valid container (e.g. certain AAC/ADTS or WAV variants)
            if let Ok((dur_ms, sr, ch)) = probe_with_symphonia(path) {
                return ExtractedMetadata {
                    title: default_title,
                    artist: "Unknown Artist".to_string(),
                    album: default_album,
                    album_artist: String::new(),
                    track_number: None,
                    disc_number: None,
                    year: None,
                    genre: None,
                    duration_ms: dur_ms,
                    bitrate_kbps: None,
                    sample_rate: sr,
                    channels: ch,
                    artwork_hash: None,
                    status: "ok",
                    status_detail: None,
                };
            }

            // On Windows, WMA/OPUS may still be playable via Windows Media Foundation even if lofty failed
            if matches!(ext_lower, "wma" | "opus") {
                return ExtractedMetadata {
                    title: default_title,
                    artist: "Unknown Artist".to_string(),
                    album: default_album,
                    album_artist: String::new(),
                    track_number: None,
                    disc_number: None,
                    year: None,
                    genre: None,
                    duration_ms: 0,
                    bitrate_kbps: None,
                    sample_rate: None,
                    channels: None,
                    artwork_hash: None,
                    status: "ok",
                    status_detail: None,
                };
            }

            ExtractedMetadata {
                title: default_title,
                artist: "Unknown Artist".to_string(),
                album: default_album,
                album_artist: String::new(),
                track_number: None,
                disc_number: None,
                year: None,
                genre: None,
                duration_ms: 0,
                bitrate_kbps: None,
                sample_rate: None,
                channels: None,
                artwork_hash: None,
                status: "corrupted",
                status_detail: Some(format!("Unreadable or corrupted audio stream: {lofty_err}")),
            }
        }
    }
}

fn probe_with_symphonia(path: &Path) -> Result<(i64, Option<i64>, Option<i64>), ()> {
    use symphonia::core::formats::FormatOptions;
    use symphonia::core::io::MediaSourceStream;
    use symphonia::core::meta::MetadataOptions;
    use symphonia::core::probe::Hint;

    let file = File::open(path).map_err(|_| ())?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }
    let probed = symphonia::default::get_probe()
        .format(
            &hint,
            mss,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .map_err(|_| ())?;

    let track = probed.format.default_track().ok_or(())?;
    let params = &track.codec_params;
    let sr = params.sample_rate.map(|v| v as i64);
    let ch = params.channels.map(|c| c.count() as i64);
    let dur_ms = match (params.n_frames, params.sample_rate) {
        (Some(n), Some(rate)) if rate > 0 => ((n as f64 / rate as f64) * 1000.0) as i64,
        _ => 0,
    };
    Ok((dur_ms, sr, ch))
}

#[derive(Debug, Clone)]
pub struct ScanResultSummary {
    pub folder_id: i64,
    pub added: usize,
    pub updated: usize,
    pub skipped: usize,
    pub missing: usize,
    pub issues: usize,
}

pub fn scan_folder_sync<F>(
    db: &Database,
    folder: &MusicFolder,
    extract_artwork: bool,
    cancel_flag: Option<&Arc<AtomicBool>>,
    mut on_progress: F,
) -> Result<ScanResultSummary, String>
where
    F: FnMut(ScanProgress),
{
    let root_path = PathBuf::from(&folder.path);
    if !root_path.exists() {
        return Err(format!("Folder does not exist on disk: {}", folder.path));
    }

    on_progress(ScanProgress {
        folder_id: folder.id,
        folder_name: folder.name.clone(),
        phase: "discovering".to_string(),
        processed: 0,
        total: 0,
        added: 0,
        updated: 0,
        skipped: 0,
        missing: 0,
        issues: 0,
        current_file: String::new(),
    });

    // Discover audio files recursively (strictly read-only)
    let mut discovered: Vec<(PathBuf, String, &'static str, bool, i64, i64)> = Vec::new();
    for entry in WalkDir::new(&root_path).follow_links(false).into_iter().flatten() {
        if let Some(flag) = cancel_flag {
            if flag.load(Ordering::Relaxed) {
                break;
            }
        }
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let ext_lower = match path.extension().and_then(|e| e.to_str()) {
            Some(e) => e.to_ascii_lowercase(),
            None => continue,
        };
        let (fmt, is_supported) = match classify_extension(&ext_lower) {
            Some(v) => v,
            None => continue,
        };
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let file_size = meta.len() as i64;
        let modified_time = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        discovered.push((
            path.to_path_buf(),
            ext_lower,
            fmt,
            is_supported,
            file_size,
            modified_time,
        ));
    }

    let existing_list = db.with_conn(|conn| get_existing_folder_files(conn, folder.id))?;
    let existing_by_path: HashMap<String, _> = existing_list
        .iter()
        .map(|e| (e.file_path.clone(), e.clone()))
        .collect();

    // Map (file_name, file_size) -> candidates for moved file detection
    let mut missing_candidates: HashMap<(String, i64), Vec<i64>> = HashMap::new();
    let mut seen_paths: HashSet<String> = HashSet::with_capacity(discovered.len());

    let mut normalized_items = Vec::with_capacity(discovered.len());
    for (p, ext_lower, fmt, is_supported, size, mtime) in discovered {
        let norm = normalize_windows_path(&p);
        seen_paths.insert(norm.clone());
        normalized_items.push((p, norm, ext_lower, fmt, is_supported, size, mtime));
    }

    for existing in &existing_list {
        if !seen_paths.contains(&existing.file_path) {
            missing_candidates
                .entry((existing.file_name.clone(), existing.file_size))
                .or_default()
                .push(existing.id);
        }
    }

    let total = normalized_items.len();
    let mut added = 0usize;
    let mut updated = 0usize;
    let mut skipped = 0usize;
    let mut issues = 0usize;
    let mut relocated_ids: HashSet<i64> = HashSet::new();
    let mut last_emit = Instant::now();

    for (idx, (path, norm_path, ext_lower, fmt, is_supported, file_size, modified_time)) in
        normalized_items.into_iter().enumerate()
    {
        if let Some(flag) = cancel_flag {
            if flag.load(Ordering::Relaxed) {
                break;
            }
        }

        let file_name = path
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_default();
        let relative_dir = compute_relative_dir(&root_path, &path);

        if let Some(existing) = existing_by_path.get(&norm_path) {
            if existing.file_size == file_size
                && existing.modified_time == modified_time
                && existing.status != "missing"
            {
                skipped += 1;
                if existing.status != "ok" {
                    issues += 1;
                }
                if last_emit.elapsed().as_millis() >= 100 || idx + 1 == total {
                    last_emit = Instant::now();
                    on_progress(ScanProgress {
                        folder_id: folder.id,
                        folder_name: folder.name.clone(),
                        phase: "scanning".to_string(),
                        processed: idx + 1,
                        total,
                        added,
                        updated,
                        skipped,
                        missing: 0,
                        issues,
                        current_file: file_name,
                    });
                }
                continue;
            }
        } else if let Some(ids) = missing_candidates.get_mut(&(file_name.clone(), file_size)) {
            if let Some(reloc_id) = ids.pop() {
                relocated_ids.insert(reloc_id);
                db.with_conn(|conn| {
                    relocate_song_path(conn, reloc_id, &norm_path, &relative_dir, modified_time)
                })?;
                updated += 1;
                continue;
            }
        }

        let meta = read_file_metadata(
            &path,
            &ext_lower,
            is_supported,
            extract_artwork,
            &db.artwork_dir,
        );
        if meta.status != "ok" {
            issues += 1;
        }
        let is_new = !existing_by_path.contains_key(&norm_path);

        db.with_conn(|conn| {
            upsert_song(
                conn,
                &UpsertSongInput {
                    folder_id: folder.id,
                    file_path: &norm_path,
                    relative_dir: &relative_dir,
                    file_name: &file_name,
                    format: fmt,
                    title: &meta.title,
                    artist: &meta.artist,
                    album: &meta.album,
                    album_artist: &meta.album_artist,
                    track_number: meta.track_number,
                    disc_number: meta.disc_number,
                    year: meta.year,
                    genre: meta.genre.as_deref(),
                    duration_ms: meta.duration_ms,
                    bitrate_kbps: meta.bitrate_kbps,
                    sample_rate: meta.sample_rate,
                    channels: meta.channels,
                    file_size,
                    modified_time,
                    artwork_hash: meta.artwork_hash.as_deref(),
                    status: meta.status,
                    status_detail: meta.status_detail.as_deref(),
                },
            )?;
            Ok(())
        })?;

        if is_new {
            added += 1;
        } else {
            updated += 1;
        }

        if last_emit.elapsed().as_millis() >= 100 || idx + 1 == total {
            last_emit = Instant::now();
            on_progress(ScanProgress {
                folder_id: folder.id,
                folder_name: folder.name.clone(),
                phase: "scanning".to_string(),
                processed: idx + 1,
                total,
                added,
                updated,
                skipped,
                missing: 0,
                issues,
                current_file: file_name,
            });
        }
    }

    // Mark remaining unseen paths as missing
    let mut missing = 0usize;
    db.with_conn(|conn| {
        for existing in &existing_list {
            if !seen_paths.contains(&existing.file_path) && !relocated_ids.contains(&existing.id) {
                mark_song_status(
                    conn,
                    existing.id,
                    "missing",
                    Some("File was moved or deleted from its original location."),
                )?;
                missing += 1;
            }
        }
        update_folder_scanned_at(conn, folder.id, now_unix_ms())?;
        prune_orphaned_artists_and_albums(conn)?;
        Ok(())
    })?;

    on_progress(ScanProgress {
        folder_id: folder.id,
        folder_name: folder.name.clone(),
        phase: "complete".to_string(),
        processed: total,
        total,
        added,
        updated,
        skipped,
        missing,
        issues,
        current_file: String::new(),
    });

    Ok(ScanResultSummary {
        folder_id: folder.id,
        added,
        updated,
        skipped,
        missing,
        issues,
    })
}
