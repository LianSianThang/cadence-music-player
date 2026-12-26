use lofty::config::ParseOptions;
use lofty::prelude::*;
use lofty::probe::Probe;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub time_ms: Option<u64>,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SongLyrics {
    pub found: bool,
    pub synced: bool,
    pub source: Option<String>, // "lrc" | "txt" | "embedded"
    pub source_path: Option<String>,
    pub lines: Vec<LyricLine>,
}

impl SongLyrics {
    pub fn empty() -> Self {
        Self {
            found: false,
            synced: false,
            source: None,
            source_path: None,
            lines: Vec::new(),
        }
    }
}

fn decode_text_bytes(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(&bytes[3..]).into_owned();
    }
    if bytes.starts_with(&[0xFF, 0xFE]) && bytes.len() >= 2 {
        let mut units = Vec::with_capacity((bytes.len() - 2) / 2);
        for chunk in bytes[2..].chunks_exact(2) {
            units.push(u16::from_le_bytes([chunk[0], chunk[1]]));
        }
        return String::from_utf16_lossy(&units);
    }
    if bytes.starts_with(&[0xFE, 0xFF]) && bytes.len() >= 2 {
        let mut units = Vec::with_capacity((bytes.len() - 2) / 2);
        for chunk in bytes[2..].chunks_exact(2) {
            units.push(u16::from_be_bytes([chunk[0], chunk[1]]));
        }
        return String::from_utf16_lossy(&units);
    }
    String::from_utf8_lossy(bytes).into_owned()
}

fn is_metadata_header(tag_inner: &str) -> bool {
    let Some((key, _)) = tag_inner.split_once(':') else {
        return false;
    };
    let k = key.trim().to_ascii_lowercase();
    matches!(
        k.as_str(),
        "ti" | "ar" | "al" | "au" | "by" | "length" | "re" | "ve" | "offset" | "tool" | "id"
    )
}

fn parse_offset_tag(tag_inner: &str) -> Option<i64> {
    let (key, val) = tag_inner.split_once(':')?;
    if !key.trim().eq_ignore_ascii_case("offset") {
        return None;
    }
    val.trim().parse::<i64>().ok()
}

fn parse_timestamp(tag_inner: &str) -> Option<u64> {
    let (min_str, rest) = tag_inner.trim().split_once(':')?;
    if min_str.is_empty() || !min_str.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let minutes: u64 = min_str.parse().ok()?;

    let (sec_str, frac_opt) = if let Some((s, f)) = rest.split_once('.') {
        (s, Some(f))
    } else if let Some((s, f)) = rest.split_once(':') {
        (s, Some(f))
    } else {
        (rest, None)
    };

    if sec_str.is_empty() || !sec_str.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let seconds: u64 = sec_str.parse().ok()?;

    let millis: u64 = match frac_opt {
        None => 0,
        Some(f) => {
            if f.is_empty() || !f.chars().all(|c| c.is_ascii_digit()) {
                return None;
            }
            match f.len() {
                1 => f.parse::<u64>().ok()? * 100,
                2 => f.parse::<u64>().ok()? * 10,
                3 => f.parse::<u64>().ok()?,
                _ => f[..3].parse::<u64>().ok()?,
            }
        }
    };

    Some(minutes * 60_000 + seconds * 1_000 + millis)
}

fn strip_inline_word_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find('<') {
        out.push_str(&rest[..start]);
        let after_lt = &rest[start + 1..];
        if let Some(end) = after_lt.find('>') {
            let inner = &after_lt[..end];
            if parse_timestamp(inner).is_some() {
                rest = &after_lt[end + 1..];
                continue;
            }
            out.push('<');
            out.push_str(inner);
            out.push('>');
            rest = &after_lt[end + 1..];
        } else {
            out.push_str(&rest[start..]);
            rest = "";
        }
    }
    out.push_str(rest);
    out.trim().to_string()
}

pub fn parse_lyrics_text(raw: &str) -> (bool, Vec<LyricLine>) {
    let mut offset_ms: i64 = 0;
    let mut raw_synced: Vec<(i64, String)> = Vec::new();
    let mut plain_raw: Vec<String> = Vec::new();

    for line in raw.lines() {
        let trimmed = line.trim_end_matches('\r').trim();

        let mut remaining = trimmed;
        let mut line_times: Vec<i64> = Vec::new();
        let mut skip_header = false;

        while remaining.starts_with('[') {
            let Some(close_idx) = remaining.find(']') else {
                break;
            };
            let inner = &remaining[1..close_idx];
            if let Some(off) = parse_offset_tag(inner) {
                offset_ms = off;
                skip_header = true;
                remaining = remaining[close_idx + 1..].trim_start();
                break;
            } else if let Some(ts) = parse_timestamp(inner) {
                line_times.push(ts as i64);
                remaining = remaining[close_idx + 1..].trim_start();
            } else if is_metadata_header(inner) {
                skip_header = true;
                break;
            } else {
                break;
            }
        }

        if skip_header && line_times.is_empty() {
            continue;
        }

        if !line_times.is_empty() {
            let text = strip_inline_word_tags(remaining);
            for ts in line_times {
                raw_synced.push((ts, text.clone()));
            }
        } else {
            plain_raw.push(trimmed.to_string());
        }
    }

    if !raw_synced.is_empty() {
        let mut synced_lines: Vec<LyricLine> = raw_synced
            .into_iter()
            .map(|(ts, text)| {
                let adjusted = (ts + offset_ms).max(0) as u64;
                LyricLine {
                    time_ms: Some(adjusted),
                    text,
                }
            })
            .collect();
        synced_lines.sort_by_key(|l| l.time_ms.unwrap_or(0));
        return (true, synced_lines);
    }

    // Plain unsynced lyrics: trim leading/trailing blanks, collapse >2 consecutive blanks
    let mut lines: Vec<LyricLine> = Vec::new();
    let mut blank_run = 0usize;
    for s in plain_raw {
        if s.is_empty() {
            if lines.is_empty() {
                continue;
            }
            blank_run += 1;
            if blank_run <= 1 {
                lines.push(LyricLine {
                    time_ms: None,
                    text: String::new(),
                });
            }
        } else {
            blank_run = 0;
            lines.push(LyricLine {
                time_ms: None,
                text: s,
            });
        }
    }
    while lines.last().is_some_and(|l| l.text.is_empty()) {
        lines.pop();
    }

    (false, lines)
}

fn normalize_stem(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut prev_space = false;
    for ch in s.trim().chars() {
        let mapped = match ch {
            '_' | '-' | '.' => ' ',
            c => c.to_ascii_lowercase(),
        };
        if mapped.is_whitespace() {
            if !prev_space && !out.is_empty() {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(mapped);
            prev_space = false;
        }
    }
    out.trim().to_string()
}

fn read_sidecar_file(path: &Path, ext: &str) -> Option<SongLyrics> {
    let bytes = fs::read(path).ok()?;
    let text = decode_text_bytes(&bytes);
    let (synced, lines) = parse_lyrics_text(&text);
    if lines.is_empty() {
        return None;
    }
    Some(SongLyrics {
        found: true,
        synced,
        source: Some(ext.to_string()),
        source_path: Some(path.to_string_lossy().to_string()),
        lines,
    })
}

fn collect_lyric_candidates(dir: &Path) -> Vec<(PathBuf, String, String)> {
    let mut files = Vec::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return files;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
            continue;
        };
        let ext_lower = ext.to_ascii_lowercase();
        if ext_lower != "lrc" && ext_lower != "txt" {
            continue;
        }
        let Some(stem) = path
            .file_stem()
            .and_then(|s| s.to_str())
            .map(|s| s.to_string())
        else {
            continue;
        };
        files.push((path, stem, ext_lower));
    }
    files
}

fn strip_known_suffix(stem: &str) -> &str {
    const SUFFIX: &str = "_private";
    if stem.len() > SUFFIX.len() && stem[stem.len() - SUFFIX.len()..].eq_ignore_ascii_case(SUFFIX) {
        &stem[..stem.len() - SUFFIX.len()]
    } else {
        stem
    }
}

fn find_exact_sidecar(files: &[(PathBuf, String, String)], target_stem: &str) -> Option<SongLyrics> {
    for target_ext in ["lrc", "txt"] {
        // Prefer exact stem match first
        for (path, stem, ext) in files {
            if ext == target_ext && stem.eq_ignore_ascii_case(target_stem) {
                if let Some(lyrics) = read_sidecar_file(path, ext) {
                    return Some(lyrics);
                }
            }
        }
        // Fallback to stem matching after stripping known suffix (e.g. `_private`)
        for (path, stem, ext) in files {
            if ext == target_ext {
                let stripped = strip_known_suffix(stem);
                if stripped.len() != stem.len() && stripped.eq_ignore_ascii_case(target_stem) {
                    if let Some(lyrics) = read_sidecar_file(path, ext) {
                        return Some(lyrics);
                    }
                }
            }
        }
    }
    None
}

fn find_fuzzy_sidecar(
    files: &[(PathBuf, String, String)],
    normalized_keys: &[String],
) -> Option<SongLyrics> {
    for target_ext in ["lrc", "txt"] {
        for (path, stem, ext) in files {
            if ext != target_ext {
                continue;
            }
            let norm = normalize_stem(strip_known_suffix(stem));
            if !norm.is_empty() && normalized_keys.iter().any(|k| k == &norm) {
                if let Some(lyrics) = read_sidecar_file(path, ext) {
                    return Some(lyrics);
                }
            }
        }
    }
    None
}

fn load_embedded_lyrics(song_path: &Path) -> Option<SongLyrics> {
    let probe = Probe::open(song_path).ok()?;
    let tagged = probe
        .options(ParseOptions::new().read_cover_art(false))
        .read()
        .ok()?;
    let tag = tagged.primary_tag().or_else(|| tagged.first_tag())?;

    let raw = tag
        .get_string(&ItemKey::Lyrics)
        .or_else(|| tag.get_string(&ItemKey::Unknown("LYRICS".to_string())))
        .or_else(|| tag.get_string(&ItemKey::Unknown("UNSYNCEDLYRICS".to_string())))?;

    let (synced, lines) = parse_lyrics_text(raw);
    if lines.is_empty() {
        return None;
    }
    Some(SongLyrics {
        found: true,
        synced,
        source: Some("embedded".to_string()),
        source_path: None,
        lines,
    })
}

pub fn load_lyrics_for_song(song_path: &Path, title: &str, artist: &str) -> SongLyrics {
    let song_stem = song_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_string();

    if let Some(parent) = song_path.parent() {
        let mut search_dirs: Vec<PathBuf> = vec![parent.to_path_buf()];
        let mut seen_canon: Vec<PathBuf> = vec![
            fs::canonicalize(parent).unwrap_or_else(|_| parent.to_path_buf()),
        ];
        for sub in ["lyric", "Lyric", "lyrics", "Lyrics"] {
            let candidate = parent.join(sub);
            if candidate.is_dir() {
                let canon = fs::canonicalize(&candidate).unwrap_or_else(|_| candidate.clone());
                if !seen_canon.contains(&canon) {
                    seen_canon.push(canon);
                    search_dirs.push(candidate);
                }
            }
        }

        let dir_files: Vec<Vec<(PathBuf, String, String)>> = search_dirs
            .iter()
            .map(|d| collect_lyric_candidates(d))
            .collect();

        // 1 & 2. Exact stem match (.lrc then .txt) in song dir, then lyrics/ subfolder
        if !song_stem.is_empty() {
            for files in &dir_files {
                if let Some(lyrics) = find_exact_sidecar(files, &song_stem) {
                    return lyrics;
                }
            }
        }

        // 3. Fuzzy normalized stem match
        let mut keys = Vec::new();
        for raw_key in [
            song_stem.clone(),
            title.to_string(),
            if !artist.is_empty() && !title.is_empty() {
                format!("{artist} - {title}")
            } else {
                String::new()
            },
            if !artist.is_empty() && !title.is_empty() {
                format!("{title} - {artist}")
            } else {
                String::new()
            },
        ] {
            let norm = normalize_stem(&raw_key);
            if !norm.is_empty() && !keys.contains(&norm) {
                keys.push(norm);
            }
        }

        for files in &dir_files {
            if let Some(lyrics) = find_fuzzy_sidecar(files, &keys) {
                return lyrics;
            }
        }
    }

    // 4. Embedded lyrics tags fallback
    if let Some(lyrics) = load_embedded_lyrics(song_path) {
        return lyrics;
    }

    SongLyrics::empty()
}
