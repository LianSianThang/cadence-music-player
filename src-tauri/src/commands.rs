use crate::audio::engine::{
    AudioEngine, EqStatePayload, OutputDeviceInfo, PlaybackStateSnapshot, SleepTimerState,
};
use crate::audio::eq::{resample_band_gains, EqMode, EqSettings};
use crate::db::models::*;
use crate::db::queries;
use crate::db::Database;
use crate::desktop;
use crate::desktop::power::SleepInhibitor;
use crate::scanner::{artwork, normalize_windows_path, scan_folder_sync};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, LogicalSize, Manager, Size, State};

#[derive(Clone)]
pub struct AppState {
    pub db: Database,
    pub engine: Arc<AudioEngine>,
    pub sleep_inhibitor: Arc<SleepInhibitor>,
    pub scanning_flag: Arc<AtomicBool>,
    pub cancel_scan: Arc<AtomicBool>,
}

pub fn persist_session_now(state: &AppState) {
    let snap = state.engine.get_snapshot();
    let eq = state.engine.get_eq_state().settings;
    let session = PlaybackSessionState {
        last_song_id: snap.current_song.as_ref().map(|s| s.id),
        last_position_ms: snap.position_ms,
        volume: snap.volume,
        muted: snap.muted,
        shuffle: snap.shuffle,
        repeat_mode: snap.repeat_mode,
        queue_song_ids: snap.queue.iter().map(|s| s.id).collect(),
        eq_enabled: eq.enabled,
        eq_mode: eq.mode.as_str().to_string(),
        eq_preamp: eq.preamp_db,
        eq_bands: eq.bands_db,
        eq_active_preset: eq.active_preset,
    };
    let _ = state
        .db
        .with_conn(|conn| queries::save_playback_session(conn, &session));
}

fn spawn_scan_for_folders(app: AppHandle, state: AppState, folders: Vec<MusicFolder>) {
    if folders.is_empty() {
        return;
    }
    if state
        .scanning_flag
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }
    state.cancel_scan.store(false, Ordering::SeqCst);

    let extract_artwork = state
        .db
        .with_conn(queries::get_app_settings)
        .map(|s| s.extract_artwork)
        .unwrap_or(true);

    std::thread::Builder::new()
        .name("cadence-scanner".into())
        .spawn(move || {
            let mut total_added = 0usize;
            let mut total_updated = 0usize;
            let mut total_missing = 0usize;
            let mut total_issues = 0usize;

            for folder in &folders {
                if state.cancel_scan.load(Ordering::Relaxed) {
                    break;
                }
                let app_ev = app.clone();
                match scan_folder_sync(
                    &state.db,
                    folder,
                    extract_artwork,
                    Some(&state.cancel_scan),
                    move |progress| {
                        let _ = app_ev.emit("scanner:progress", progress);
                    },
                ) {
                    Ok(sum) => {
                        total_added += sum.added;
                        total_updated += sum.updated;
                        total_missing += sum.missing;
                        total_issues += sum.issues;
                    }
                    Err(err) => {
                        log::error!("Scan error for {}: {err}", folder.path);
                    }
                }
            }

            state.scanning_flag.store(false, Ordering::SeqCst);
            let _ = app.emit(
                "scanner:complete",
                serde_json::json!({
                    "added": total_added,
                    "updated": total_updated,
                    "missing": total_missing,
                    "issues": total_issues
                }),
            );
        })
        .ok();
}

// --- Library & Folder Commands ---

#[tauri::command]
pub fn add_music_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<MusicFolder, String> {
    let pb = PathBuf::from(&path);
    if !pb.exists() || !pb.is_dir() {
        return Err("Selected path is not a valid directory.".to_string());
    }
    let norm = normalize_windows_path(&pb);
    let name = PathBuf::from(&norm)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| norm.clone());

    let folder = state
        .db
        .with_conn(|conn| queries::add_music_folder(conn, &norm, &name))?;
    spawn_scan_for_folders(app, state.inner().clone(), vec![folder.clone()]);
    Ok(folder)
}

#[tauri::command]
pub fn remove_music_folder(state: State<'_, AppState>, folder_id: i64) -> Result<(), String> {
    state
        .db
        .with_conn(|conn| queries::remove_music_folder(conn, folder_id))
}

#[tauri::command]
pub fn get_music_folders(state: State<'_, AppState>) -> Result<Vec<MusicFolder>, String> {
    state.db.with_conn(queries::get_music_folders)
}

#[tauri::command]
pub fn scan_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    folder_id: i64,
) -> Result<(), String> {
    let folder = state
        .db
        .with_conn(|conn| queries::get_music_folder_by_id(conn, folder_id))?
        .ok_or_else(|| "Music folder not found.".to_string())?;
    spawn_scan_for_folders(app, state.inner().clone(), vec![folder]);
    Ok(())
}

#[tauri::command]
pub fn scan_all_folders(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let folders = state.db.with_conn(queries::get_music_folders)?;
    spawn_scan_for_folders(app, state.inner().clone(), folders);
    Ok(())
}

#[tauri::command]
pub fn get_songs(state: State<'_, AppState>, query: SongQuery) -> Result<Vec<Song>, String> {
    let art_dir = state.db.artwork_dir.clone();
    state
        .db
        .with_conn(|conn| queries::query_songs(conn, &query, &art_dir))
}

#[tauri::command]
pub fn get_folder_tree(state: State<'_, AppState>) -> Result<Vec<FolderNode>, String> {
    state.db.with_conn(queries::get_folder_tree)
}

#[tauri::command]
pub fn get_artists(state: State<'_, AppState>) -> Result<Vec<ArtistSummary>, String> {
    let art_dir = state.db.artwork_dir.clone();
    state
        .db
        .with_conn(|conn| queries::get_artists(conn, &art_dir))
}

#[tauri::command]
pub fn get_albums(state: State<'_, AppState>) -> Result<Vec<AlbumSummary>, String> {
    let art_dir = state.db.artwork_dir.clone();
    state
        .db
        .with_conn(|conn| queries::get_albums(conn, &art_dir))
}

#[tauri::command]
pub fn get_recently_played(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<Song>, String> {
    let art_dir = state.db.artwork_dir.clone();
    state
        .db
        .with_conn(|conn| queries::get_recently_played(conn, limit.unwrap_or(20), &art_dir))
}

#[tauri::command]
pub fn get_recently_added(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<Song>, String> {
    let art_dir = state.db.artwork_dir.clone();
    state
        .db
        .with_conn(|conn| queries::get_recently_added(conn, limit.unwrap_or(24), &art_dir))
}

#[tauri::command]
pub fn get_playback_history(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<PlaybackHistoryEntry>, String> {
    let art_dir = state.db.artwork_dir.clone();
    state
        .db
        .with_conn(|conn| queries::get_playback_history(conn, limit.unwrap_or(40), &art_dir))
}

#[tauri::command]
pub fn get_library_stats(state: State<'_, AppState>) -> Result<LibraryStats, String> {
    state.db.with_conn(queries::get_library_stats)
}

#[tauri::command]
pub fn cleanup_missing_songs(state: State<'_, AppState>) -> Result<usize, String> {
    state.db.with_conn(queries::cleanup_missing_songs)
}

#[tauri::command]
pub fn get_artwork_cache_stats(state: State<'_, AppState>) -> ArtworkCacheStats {
    artwork::get_artwork_cache_stats(&state.db.artwork_dir)
}

#[tauri::command]
pub fn clear_artwork_cache(state: State<'_, AppState>) -> Result<usize, String> {
    artwork::clear_artwork_cache(&state.db.artwork_dir)
}

// --- Playback Commands ---

#[tauri::command]
pub fn play_song(state: State<'_, AppState>, song_id: i64) -> Result<(), String> {
    let art_dir = state.db.artwork_dir.clone();
    let song = state
        .db
        .with_conn(|conn| queries::get_song_by_id(conn, song_id, &art_dir))?
        .ok_or_else(|| "Song not found in library.".to_string())?;
    if song.status != "ok" {
        return Err(song
            .status_detail
            .unwrap_or_else(|| format!("Song cannot be played (status: {}).", song.status)));
    }
    state.engine.play_song(song)
}

#[tauri::command]
pub fn play_queue(
    state: State<'_, AppState>,
    song_ids: Vec<i64>,
    start_index: Option<usize>,
) -> Result<(), String> {
    let art_dir = state.db.artwork_dir.clone();
    let songs = state
        .db
        .with_conn(|conn| queries::get_songs_by_ids(conn, &song_ids, &art_dir))?;
    let idx = start_index.unwrap_or(0);
    state.engine.play_queue(songs, idx)
}

#[tauri::command]
pub fn jump_to_queue_pos(state: State<'_, AppState>, order_pos: usize) -> Result<(), String> {
    state.engine.jump_to_order_pos(order_pos)
}

#[tauri::command]
pub fn toggle_play_pause(state: State<'_, AppState>) {
    state.engine.toggle_play_pause();
}

#[tauri::command]
pub fn pause_playback(state: State<'_, AppState>) {
    state.engine.pause();
    persist_session_now(&state);
}

#[tauri::command]
pub fn resume_playback(state: State<'_, AppState>) {
    state.engine.resume();
}

#[tauri::command]
pub fn stop_playback(state: State<'_, AppState>) {
    state.engine.stop();
}

#[tauri::command]
pub fn next_track(state: State<'_, AppState>) {
    state.engine.next_track();
}

#[tauri::command]
pub fn previous_track(state: State<'_, AppState>) {
    state.engine.previous_track();
}

#[tauri::command]
pub fn seek_to(state: State<'_, AppState>, position_ms: u64) {
    state.engine.seek_to(position_ms);
}

#[tauri::command]
pub fn set_volume(state: State<'_, AppState>, volume: f32) {
    state.engine.set_volume(volume);
}

#[tauri::command]
pub fn set_muted(state: State<'_, AppState>, muted: bool) {
    state.engine.set_muted(muted);
}

#[tauri::command]
pub fn set_shuffle(state: State<'_, AppState>, shuffle: bool) {
    state.engine.set_shuffle(shuffle);
    persist_session_now(&state);
}

#[tauri::command]
pub fn set_repeat_mode(state: State<'_, AppState>, mode: String) {
    state.engine.set_repeat_mode(mode);
    persist_session_now(&state);
}

#[tauri::command]
pub fn get_playback_state(state: State<'_, AppState>) -> PlaybackStateSnapshot {
    state.engine.get_snapshot()
}

#[tauri::command]
pub fn get_output_devices() -> Vec<OutputDeviceInfo> {
    AudioEngine::list_output_devices()
}

#[tauri::command]
pub fn set_output_device(
    state: State<'_, AppState>,
    device_name: Option<String>,
) -> Result<(), String> {
    state.engine.set_output_device(device_name.clone())?;
    let mut settings = state.db.with_conn(queries::get_app_settings)?;
    settings.output_device = device_name;
    state
        .db
        .with_conn(|conn| queries::save_app_settings(conn, &settings))?;
    Ok(())
}

#[tauri::command]
pub fn add_to_queue(state: State<'_, AppState>, song_ids: Vec<i64>) -> Result<(), String> {
    let art_dir = state.db.artwork_dir.clone();
    let songs = state
        .db
        .with_conn(|conn| queries::get_songs_by_ids(conn, &song_ids, &art_dir))?;
    state.engine.add_to_queue(songs);
    Ok(())
}

#[tauri::command]
pub fn play_next_in_queue(state: State<'_, AppState>, song_ids: Vec<i64>) -> Result<(), String> {
    let art_dir = state.db.artwork_dir.clone();
    let songs = state
        .db
        .with_conn(|conn| queries::get_songs_by_ids(conn, &song_ids, &art_dir))?;
    state.engine.play_next_in_queue(songs);
    Ok(())
}

#[tauri::command]
pub fn remove_from_queue(state: State<'_, AppState>, queue_index: usize) {
    state.engine.remove_from_queue(queue_index);
}

#[tauri::command]
pub fn set_visualizer_enabled(state: State<'_, AppState>, enabled: bool) {
    state.engine.set_visualizer_enabled(enabled);
}

// --- Equalizer Commands ---

#[tauri::command]
pub fn get_eq_state(state: State<'_, AppState>) -> EqStatePayload {
    state.engine.get_eq_state()
}

#[tauri::command]
pub fn set_eq_enabled(state: State<'_, AppState>, enabled: bool) -> EqStatePayload {
    let mut s = state.engine.get_eq_state().settings;
    s.enabled = enabled;
    let payload = state.engine.apply_eq_settings(s);
    persist_session_now(&state);
    payload
}

#[tauri::command]
pub fn set_eq_mode(state: State<'_, AppState>, mode: String) -> EqStatePayload {
    let mut s = state.engine.get_eq_state().settings;
    let next_mode = EqMode::from_str_lossy(&mode);
    if s.mode != next_mode {
        s.bands_db = resample_band_gains(&s.bands_db, next_mode.frequencies().len());
        s.mode = next_mode;
        s.active_preset = "Custom".to_string();
    }
    let payload = state.engine.apply_eq_settings(s);
    persist_session_now(&state);
    payload
}

#[tauri::command]
pub fn set_eq_preamp(state: State<'_, AppState>, preamp_db: f32) -> EqStatePayload {
    let mut s = state.engine.get_eq_state().settings;
    s.preamp_db = preamp_db.clamp(-12.0, 12.0);
    s.active_preset = "Custom".to_string();
    let payload = state.engine.apply_eq_settings(s);
    persist_session_now(&state);
    payload
}

#[tauri::command]
pub fn set_eq_band(
    state: State<'_, AppState>,
    band_index: usize,
    gain_db: f32,
) -> EqStatePayload {
    let mut s = state.engine.get_eq_state().settings;
    if band_index < s.bands_db.len() {
        s.bands_db[band_index] = gain_db.clamp(-12.0, 12.0);
        s.active_preset = "Custom".to_string();
    }
    let payload = state.engine.apply_eq_settings(s);
    persist_session_now(&state);
    payload
}

#[tauri::command]
pub fn set_eq_bands(
    state: State<'_, AppState>,
    preamp_db: f32,
    bands_db: Vec<f32>,
) -> EqStatePayload {
    let mut s = state.engine.get_eq_state().settings;
    s.preamp_db = preamp_db.clamp(-12.0, 12.0);
    s.bands_db = bands_db;
    s.active_preset = "Custom".to_string();
    let payload = state.engine.apply_eq_settings(s);
    persist_session_now(&state);
    payload
}

#[tauri::command]
pub fn reset_eq(state: State<'_, AppState>) -> EqStatePayload {
    let mut s = state.engine.get_eq_state().settings;
    s.preamp_db = 0.0;
    s.bands_db = vec![0.0; s.mode.frequencies().len()];
    s.active_preset = "Flat".to_string();
    let payload = state.engine.apply_eq_settings(s);
    persist_session_now(&state);
    payload
}

#[tauri::command]
pub fn get_eq_presets(state: State<'_, AppState>) -> Result<Vec<EqPreset>, String> {
    state.db.with_conn(queries::get_eq_presets)
}

#[tauri::command]
pub fn apply_eq_preset(
    state: State<'_, AppState>,
    preset_name: String,
) -> Result<EqStatePayload, String> {
    let presets = state.db.with_conn(queries::get_eq_presets)?;
    let preset = presets
        .into_iter()
        .find(|p| p.name.eq_ignore_ascii_case(&preset_name))
        .ok_or_else(|| format!("EQ preset '{preset_name}' not found."))?;
    let current = state.engine.get_eq_state().settings;
    let target_mode = EqMode::from_str_lossy(&preset.mode);
    let bands = if current.mode != target_mode {
        resample_band_gains(&preset.bands, current.mode.frequencies().len())
    } else {
        preset.bands
    };

    let next = EqSettings {
        enabled: current.enabled,
        mode: current.mode,
        preamp_db: preset.preamp,
        bands_db: bands,
        active_preset: preset.name,
    };
    let payload = state.engine.apply_eq_settings(next);
    persist_session_now(&state);
    Ok(payload)
}

#[tauri::command]
pub fn save_custom_eq_preset(
    state: State<'_, AppState>,
    name: String,
) -> Result<EqPreset, String> {
    if name.trim().is_empty() {
        return Err("Preset name cannot be empty.".to_string());
    }
    let current = state.engine.get_eq_state().settings;
    let saved = state.db.with_conn(|conn| {
        queries::save_custom_eq_preset(
            conn,
            &name,
            current.mode.as_str(),
            current.preamp_db,
            &current.bands_db,
        )
    })?;
    let mut updated = current;
    updated.active_preset = saved.name.clone();
    state.engine.apply_eq_settings(updated);
    persist_session_now(&state);
    Ok(saved)
}

#[tauri::command]
pub fn rename_custom_eq_preset(
    state: State<'_, AppState>,
    preset_id: i64,
    new_name: String,
) -> Result<(), String> {
    if new_name.trim().is_empty() {
        return Err("Preset name cannot be empty.".to_string());
    }
    state
        .db
        .with_conn(|conn| queries::rename_custom_eq_preset(conn, preset_id, &new_name))
}

#[tauri::command]
pub fn delete_custom_eq_preset(
    state: State<'_, AppState>,
    preset_id: i64,
) -> Result<(), String> {
    state
        .db
        .with_conn(|conn| queries::delete_custom_eq_preset(conn, preset_id))
}

// --- Playlist Commands ---

#[tauri::command]
pub fn get_playlists(state: State<'_, AppState>) -> Result<Vec<Playlist>, String> {
    let art_dir = state.db.artwork_dir.clone();
    state
        .db
        .with_conn(|conn| queries::get_playlists(conn, &art_dir))
}

#[tauri::command]
pub fn create_playlist(
    state: State<'_, AppState>,
    name: String,
    description: Option<String>,
) -> Result<Playlist, String> {
    if name.trim().is_empty() {
        return Err("Playlist name cannot be empty.".to_string());
    }
    let art_dir = state.db.artwork_dir.clone();
    state
        .db
        .with_conn(|conn| queries::create_playlist(conn, &name, description.as_deref(), &art_dir))
}

#[tauri::command]
pub fn rename_playlist(
    state: State<'_, AppState>,
    playlist_id: i64,
    name: String,
) -> Result<(), String> {
    if name.trim().is_empty() {
        return Err("Playlist name cannot be empty.".to_string());
    }
    state
        .db
        .with_conn(|conn| queries::rename_playlist(conn, playlist_id, &name))
}

#[tauri::command]
pub fn delete_playlist(state: State<'_, AppState>, playlist_id: i64) -> Result<(), String> {
    state
        .db
        .with_conn(|conn| queries::delete_playlist(conn, playlist_id))
}

#[tauri::command]
pub fn get_playlist_songs(
    state: State<'_, AppState>,
    playlist_id: i64,
) -> Result<Vec<PlaylistSongItem>, String> {
    let art_dir = state.db.artwork_dir.clone();
    state
        .db
        .with_conn(|conn| queries::get_playlist_songs(conn, playlist_id, &art_dir))
}

#[tauri::command]
pub fn add_songs_to_playlist(
    state: State<'_, AppState>,
    playlist_id: i64,
    song_ids: Vec<i64>,
) -> Result<(), String> {
    state
        .db
        .with_conn_mut(|conn| queries::add_songs_to_playlist(conn, playlist_id, &song_ids))
}

#[tauri::command]
pub fn remove_song_from_playlist(
    state: State<'_, AppState>,
    playlist_id: i64,
    entry_id: i64,
) -> Result<(), String> {
    state
        .db
        .with_conn_mut(|conn| queries::remove_song_from_playlist(conn, playlist_id, entry_id))
}

#[tauri::command]
pub fn reorder_playlist_songs(
    state: State<'_, AppState>,
    playlist_id: i64,
    ordered_entry_ids: Vec<i64>,
) -> Result<(), String> {
    state.db.with_conn_mut(|conn| {
        queries::reorder_playlist_songs(conn, playlist_id, &ordered_entry_ids)
    })
}

// --- Settings & Window Commands ---

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    state.db.with_conn(queries::get_app_settings)
}

#[tauri::command]
pub fn update_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    state
        .db
        .with_conn(|conn| queries::save_app_settings(conn, &settings))?;
    state.engine.set_gapless(settings.gapless_playback);
    let snap = state.engine.get_snapshot();
    state
        .sleep_inhibitor
        .set_enabled(settings.prevent_sleep_during_playback, snap.status == "playing");
    if settings.output_device != snap.output_device {
        let _ = state.engine.set_output_device(settings.output_device.clone());
    }
    Ok(settings)
}

#[tauri::command]
pub fn set_compact_mode(app: AppHandle, compact: bool) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    if compact {
        let _ = window.set_min_size(Some(Size::Logical(LogicalSize::new(380.0, 210.0))));
        let _ = window.set_size(Size::Logical(LogicalSize::new(430.0, 240.0)));
        let _ = window.set_always_on_top(true);
    } else {
        let _ = window.set_always_on_top(false);
        let _ = window.set_min_size(Some(Size::Logical(LogicalSize::new(900.0, 600.0))));
        let _ = window.set_size(Size::Logical(LogicalSize::new(1280.0, 820.0)));
    }
    Ok(())
}

#[tauri::command]
pub fn toggle_desktop_widget(app: AppHandle) -> Result<bool, String> {
    desktop::toggle_desktop_widget(&app)
}

#[tauri::command]
pub fn set_desktop_widget_visible(app: AppHandle, visible: bool) -> Result<bool, String> {
    desktop::set_desktop_widget_visible(&app, visible)
}

#[tauri::command]
pub fn is_desktop_widget_visible(app: AppHandle) -> bool {
    desktop::is_desktop_widget_visible(&app)
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) {
    desktop::show_main_window(&app);
}

#[tauri::command]
pub fn quit_app(app: AppHandle, state: State<'_, AppState>) {
    state.engine.pause();
    persist_session_now(&state);
    state.sleep_inhibitor.on_playback_state(false);
    if let Some(w) = app.get_webview_window("widget") {
        let _ = w.destroy();
    }
    app.exit(0);
}

// --- Sleep Mode Timer Commands ---

#[tauri::command]
pub fn get_sleep_timer(state: State<'_, AppState>) -> SleepTimerState {
    state.engine.get_sleep_timer()
}

#[tauri::command]
pub fn set_sleep_timer_minutes(state: State<'_, AppState>, minutes: u32) -> SleepTimerState {
    state.engine.set_sleep_timer_minutes(minutes)
}

#[tauri::command]
pub fn set_sleep_timer_songs(state: State<'_, AppState>, songs: u32) -> SleepTimerState {
    state.engine.set_sleep_timer_songs(songs)
}

#[tauri::command]
pub fn cancel_sleep_timer(state: State<'_, AppState>) -> SleepTimerState {
    state.engine.cancel_sleep_timer()
}

#[tauri::command]
pub fn dismiss_sleep_timer_triggered(state: State<'_, AppState>) -> SleepTimerState {
    state.engine.dismiss_sleep_timer_triggered()
}

// --- Lyrics Command ---

#[tauri::command]
pub fn get_song_lyrics(
    state: State<'_, AppState>,
    song_id: i64,
) -> Result<crate::scanner::lyrics::SongLyrics, String> {
    let art_dir = state.db.artwork_dir.clone();
    let song = state
        .db
        .with_conn(|conn| queries::get_song_by_id(conn, song_id, &art_dir))?;
    let Some(song) = song else {
        return Ok(crate::scanner::lyrics::SongLyrics::empty());
    };
    Ok(crate::scanner::lyrics::load_lyrics_for_song(
        std::path::Path::new(&song.file_path),
        &song.title,
        &song.artist,
    ))
}
