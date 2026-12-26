use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicFolder {
    pub id: i64,
    pub path: String,
    pub name: String,
    pub added_at: i64,
    pub last_scanned_at: Option<i64>,
    pub song_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Song {
    pub id: i64,
    pub folder_id: i64,
    pub file_path: String,
    pub relative_dir: String,
    pub file_name: String,
    pub format: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub album_artist: String,
    pub artist_id: Option<i64>,
    pub album_id: Option<i64>,
    pub track_number: Option<i64>,
    pub disc_number: Option<i64>,
    pub year: Option<i64>,
    pub genre: Option<String>,
    pub duration_ms: i64,
    pub bitrate_kbps: Option<i64>,
    pub sample_rate: Option<i64>,
    pub channels: Option<i64>,
    pub file_size: i64,
    pub modified_time: i64,
    pub artwork_hash: Option<String>,
    pub artwork_path: Option<String>,
    pub status: String, // "ok" | "missing" | "unsupported" | "corrupted"
    pub status_detail: Option<String>,
    pub play_count: i64,
    pub last_played_at: Option<i64>,
    pub date_added: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistSummary {
    pub id: i64,
    pub name: String,
    pub album_count: i64,
    pub song_count: i64,
    pub total_duration_ms: i64,
    pub artwork_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumSummary {
    pub id: i64,
    pub title: String,
    pub artist_id: i64,
    pub artist_name: String,
    pub year: Option<i64>,
    pub song_count: i64,
    pub total_duration_ms: i64,
    pub artwork_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderNode {
    pub folder_id: i64,
    pub name: String,
    pub relative_dir: String,
    pub full_path: String,
    pub song_count: i64,
    pub direct_song_count: i64,
    pub children: Vec<FolderNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Playlist {
    pub id: i64,
    pub name: String,
    pub description: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub song_count: i64,
    pub total_duration_ms: i64,
    pub artwork_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistSongItem {
    pub entry_id: i64,
    pub playlist_id: i64,
    pub position: i64,
    pub added_at: i64,
    pub song: Song,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EqPreset {
    pub id: i64,
    pub name: String,
    pub is_builtin: bool,
    pub mode: String, // "5band" | "10band"
    pub preamp: f32,
    pub bands: Vec<f32>,
    pub created_at: i64,
    pub updated_at: i64,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub theme: String,              // "dark" | "light"
    pub startup_view: String,       // "home" | "library" | "folders" | "playlists"
    pub scan_on_startup: bool,
    pub minimize_to_tray: bool,
    pub default_volume: f32,        // 0.0..=1.0
    pub output_device: Option<String>,
    pub gapless_playback: bool,
    pub resume_playback: bool,
    #[serde(default = "default_true")]
    pub prevent_sleep_during_playback: bool,
    pub eq_enabled_by_default: bool,
    pub default_eq_preset: String,
    pub extract_artwork: bool,
    pub visualizer_mode: String,    // "off" | "bars" | "analyzer" | "waveform" | "lyrics"
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: "dark".to_string(),
            startup_view: "home".to_string(),
            scan_on_startup: true,
            minimize_to_tray: true,
            default_volume: 0.75,
            output_device: None,
            gapless_playback: true,
            resume_playback: true,
            prevent_sleep_during_playback: true,
            eq_enabled_by_default: true,
            default_eq_preset: "Flat".to_string(),
            extract_artwork: true,
            visualizer_mode: "bars".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackSessionState {
    pub last_song_id: Option<i64>,
    pub last_position_ms: u64,
    pub volume: f32,
    pub muted: bool,
    pub shuffle: bool,
    pub repeat_mode: String, // "off" | "all" | "one"
    pub queue_song_ids: Vec<i64>,
    pub eq_enabled: bool,
    pub eq_mode: String,
    pub eq_preamp: f32,
    pub eq_bands: Vec<f32>,
    pub eq_active_preset: String,
}

impl Default for PlaybackSessionState {
    fn default() -> Self {
        Self {
            last_song_id: None,
            last_position_ms: 0,
            volume: 0.75,
            muted: false,
            shuffle: false,
            repeat_mode: "off".to_string(),
            queue_song_ids: Vec::new(),
            eq_enabled: true,
            eq_mode: "10band".to_string(),
            eq_preamp: 0.0,
            eq_bands: vec![0.0; 10],
            eq_active_preset: "Flat".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SongQuery {
    pub search: Option<String>,
    pub sort_by: Option<String>,  // "title" | "artist" | "album" | "duration" | "date_added" | "track_number"
    pub sort_dir: Option<String>, // "asc" | "desc"
    pub folder_id: Option<i64>,
    pub relative_dir: Option<String>,
    pub include_subfolders: Option<bool>,
    pub artist_id: Option<i64>,
    pub album_id: Option<i64>,
    pub status_filter: Option<String>, // "all" | "ok" | "issues"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryStats {
    pub total_songs: i64,
    pub playable_songs: i64,
    pub issue_songs: i64,
    pub total_artists: i64,
    pub total_albums: i64,
    pub total_folders: i64,
    pub total_playlists: i64,
    pub total_duration_ms: i64,
    pub total_size_bytes: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgress {
    pub folder_id: i64,
    pub folder_name: String,
    pub phase: String, // "discovering" | "scanning" | "finalizing" | "complete"
    pub processed: usize,
    pub total: usize,
    pub added: usize,
    pub updated: usize,
    pub skipped: usize,
    pub missing: usize,
    pub issues: usize,
    pub current_file: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtworkCacheStats {
    pub file_count: usize,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackHistoryEntry {
    pub id: i64,
    pub played_at: i64,
    pub song: Song,
}
