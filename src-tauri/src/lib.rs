pub mod audio;
pub mod commands;
pub mod db;
pub mod desktop;
pub mod scanner;

use crate::audio::engine::{AudioEngine, EngineEvent};
use crate::audio::eq::{EqMode, EqSettings};
use crate::commands::{persist_session_now, AppState};
use crate::db::{queries, Database};
use crate::desktop::power::SleepInhibitor;
#[cfg(windows)]
use crate::desktop::smtc::SmtcController;
#[cfg(windows)]
use parking_lot::Mutex;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use tauri::{Emitter, Manager, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            desktop::show_main_window(app);
        }))
        .setup(|app| {
            let app_handle = app.handle().clone();
            let local_data_dir = app_handle
                .path()
                .app_local_data_dir()
                .map_err(|e| format!("Failed to resolve app_local_data_dir: {e}"))?;
            let db_path = local_data_dir.join("cadence.db");
            let artwork_dir = local_data_dir.join("artwork");

            let db = Database::open(&db_path, artwork_dir)?;
            let settings = db.with_conn(queries::get_app_settings)?;
            let session = db.with_conn(queries::get_playback_session)?;
            let presets = db.with_conn(queries::get_eq_presets)?;

            let initial_eq = if session.eq_bands.is_empty() {
                let default_p = presets
                    .iter()
                    .find(|p| p.name.eq_ignore_ascii_case(&settings.default_eq_preset));
                EqSettings {
                    enabled: settings.eq_enabled_by_default,
                    mode: EqMode::TenBand,
                    preamp_db: default_p.map(|p| p.preamp).unwrap_or(0.0),
                    bands_db: default_p
                        .map(|p| p.bands.clone())
                        .unwrap_or_else(|| vec![0.0; 10]),
                    active_preset: default_p
                        .map(|p| p.name.clone())
                        .unwrap_or_else(|| "Flat".to_string()),
                }
            } else {
                EqSettings {
                    enabled: session.eq_enabled,
                    mode: EqMode::from_str_lossy(&session.eq_mode),
                    preamp_db: session.eq_preamp,
                    bands_db: session.eq_bands.clone(),
                    active_preset: session.eq_active_preset.clone(),
                }
            };

            let initial_vol = if settings.resume_playback {
                session.volume
            } else {
                settings.default_volume
            };

            let db_for_events = db.clone();
            let app_for_events = app_handle.clone();
            let sleep_inhibitor = Arc::new(SleepInhibitor::new(settings.prevent_sleep_during_playback));
            let sleep_for_events = sleep_inhibitor.clone();
            #[cfg(windows)]
            let smtc_holder: Arc<Mutex<Option<SmtcController>>> = Arc::new(Mutex::new(None));
            #[cfg(windows)]
            let smtc_for_events = smtc_holder.clone();

            let engine = Arc::new(AudioEngine::new(
                initial_vol,
                session.muted,
                settings.output_device.clone(),
                settings.gapless_playback,
                initial_eq,
                move |ev| match ev {
                    EngineEvent::StateChanged(snap) => {
                        sleep_for_events.on_playback_state(snap.status == "playing");
                        #[cfg(windows)]
                        if let Some(smtc) = smtc_for_events.lock().as_ref() {
                            smtc.update(&snap);
                        }
                        if let Some(song) = &snap.current_song {
                            let label = format!("Cadence — {} • {}", song.title, song.artist);
                            desktop::update_tray_tooltip(&app_for_events, &label);
                        } else {
                            desktop::update_tray_tooltip(&app_for_events, "Cadence — Local Music Player");
                        }
                        let _ = app_for_events.emit("audio:state", snap);
                    }
                    EngineEvent::PositionTick {
                        position_ms,
                        duration_ms,
                    } => {
                        let _ = app_for_events.emit(
                            "audio:position",
                            serde_json::json!({
                                "positionMs": position_ms,
                                "durationMs": duration_ms
                            }),
                        );
                    }
                    EngineEvent::Visualizer(frame) => {
                        let _ = app_for_events.emit("audio:visualizer", frame);
                    }
                    EngineEvent::SongStarted { song } => {
                        let _ = db_for_events.with_conn(|conn| {
                            queries::record_song_played(conn, song.id, song.duration_ms)
                        });
                    }
                    EngineEvent::TrackError { song_id, message } => {
                        let _ = app_for_events.emit(
                            "audio:error",
                            serde_json::json!({
                                "songId": song_id,
                                "message": message
                            }),
                        );
                    }
                    EngineEvent::SleepTimerChanged(st) => {
                        if st.triggered {
                            desktop::update_tray_tooltip(
                                &app_for_events,
                                "Cadence — Sleep Mode Triggered (Paused)",
                            );
                        }
                        let _ = app_for_events.emit("audio:sleep-timer", st);
                    }
                },
            ));

            // Restore last session queue/track/position if configured
            if settings.resume_playback && !session.queue_song_ids.is_empty() {
                if let Ok(songs) = db.with_conn(|conn| {
                    queries::get_songs_by_ids(conn, &session.queue_song_ids, &db.artwork_dir)
                }) {
                    engine.restore_session(
                        songs,
                        session.last_song_id,
                        session.last_position_ms,
                        session.shuffle,
                        session.repeat_mode.clone(),
                    );
                }
            }

            // Initialize Windows SMTC (Lock Screen & Quick Settings Media Controls)
            #[cfg(windows)]
            if let Some(main_win) = app_handle.get_webview_window("main") {
                if let Ok(hwnd) = main_win.hwnd() {
                    let smtc = SmtcController::new(hwnd.0 as isize, engine.clone());
                    smtc.update(&engine.get_snapshot());
                    *smtc_holder.lock() = Some(smtc);
                }
            }

            let state = AppState {
                db: db.clone(),
                engine: engine.clone(),
                sleep_inhibitor,
                scanning_flag: Arc::new(AtomicBool::new(false)),
                cancel_scan: Arc::new(AtomicBool::new(false)),
            };

            app.manage(state.clone());

            if let Err(e) = desktop::setup_tray(&app_handle, engine.clone()) {
                log::warn!("Tray setup warning: {e}");
            }
            desktop::register_media_shortcuts(&app_handle, engine.clone());

            // Background startup scan if enabled
            if settings.scan_on_startup {
                if let Ok(folders) = db.with_conn(queries::get_music_folders) {
                    if !folders.is_empty() {
                        let app_scan = app_handle.clone();
                        let state_scan = state.clone();
                        std::thread::spawn(move || {
                            std::thread::sleep(std::time::Duration::from_millis(700));
                            let extract_artwork = state_scan
                                .db
                                .with_conn(queries::get_app_settings)
                                .map(|s| s.extract_artwork)
                                .unwrap_or(true);
                            if state_scan
                                .scanning_flag
                                .compare_exchange(
                                    false,
                                    true,
                                    std::sync::atomic::Ordering::SeqCst,
                                    std::sync::atomic::Ordering::SeqCst,
                                )
                                .is_ok()
                            {
                                let mut added = 0usize;
                                let mut updated = 0usize;
                                let mut missing = 0usize;
                                let mut issues = 0usize;
                                for f in &folders {
                                    let a2 = app_scan.clone();
                                    if let Ok(sum) = scanner::scan_folder_sync(
                                        &state_scan.db,
                                        f,
                                        extract_artwork,
                                        Some(&state_scan.cancel_scan),
                                        move |p| {
                                            let _ = a2.emit("scanner:progress", p);
                                        },
                                    ) {
                                        added += sum.added;
                                        updated += sum.updated;
                                        missing += sum.missing;
                                        issues += sum.issues;
                                    }
                                }
                                state_scan
                                    .scanning_flag
                                    .store(false, std::sync::atomic::Ordering::SeqCst);
                                let _ = app_scan.emit(
                                    "scanner:complete",
                                    serde_json::json!({
                                        "added": added,
                                        "updated": updated,
                                        "missing": missing,
                                        "issues": issues
                                    }),
                                );
                            }
                        });
                    }
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            let app = window.app_handle();
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    if window.label() == "widget" {
                        if let Some(state) = app.try_state::<AppState>() {
                            state.engine.pause();
                            persist_session_now(&state);
                            state.sleep_inhibitor.on_playback_state(false);
                        }
                        app.exit(0);
                        return;
                    }
                    if let Some(state) = app.try_state::<AppState>() {
                        persist_session_now(&state);
                        let minimize_to_tray = state
                            .db
                            .with_conn(queries::get_app_settings)
                            .map(|s| s.minimize_to_tray)
                            .unwrap_or(true);
                        if minimize_to_tray {
                            api.prevent_close();
                            let _ = window.hide();
                            let _ = desktop::set_desktop_widget_visible(app, true);
                        } else if let Some(w) = app.get_webview_window("widget") {
                            let _ = w.destroy();
                        }
                    }
                }
                WindowEvent::Destroyed => {
                    if window.label() == "main" {
                        if let Some(state) = app.try_state::<AppState>() {
                            persist_session_now(&state);
                        }
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::add_music_folder,
            commands::remove_music_folder,
            commands::get_music_folders,
            commands::scan_folder,
            commands::scan_all_folders,
            commands::get_songs,
            commands::get_folder_tree,
            commands::get_artists,
            commands::get_albums,
            commands::get_recently_played,
            commands::get_recently_added,
            commands::get_playback_history,
            commands::get_library_stats,
            commands::cleanup_missing_songs,
            commands::get_artwork_cache_stats,
            commands::clear_artwork_cache,
            commands::play_song,
            commands::play_queue,
            commands::jump_to_queue_pos,
            commands::toggle_play_pause,
            commands::pause_playback,
            commands::resume_playback,
            commands::stop_playback,
            commands::next_track,
            commands::previous_track,
            commands::seek_to,
            commands::set_volume,
            commands::set_muted,
            commands::set_shuffle,
            commands::set_repeat_mode,
            commands::get_playback_state,
            commands::get_output_devices,
            commands::set_output_device,
            commands::add_to_queue,
            commands::play_next_in_queue,
            commands::remove_from_queue,
            commands::set_visualizer_enabled,
            commands::get_song_lyrics,
            commands::get_eq_state,
            commands::set_eq_enabled,
            commands::set_eq_mode,
            commands::set_eq_preamp,
            commands::set_eq_band,
            commands::set_eq_bands,
            commands::reset_eq,
            commands::get_eq_presets,
            commands::apply_eq_preset,
            commands::save_custom_eq_preset,
            commands::rename_custom_eq_preset,
            commands::delete_custom_eq_preset,
            commands::get_playlists,
            commands::create_playlist,
            commands::rename_playlist,
            commands::delete_playlist,
            commands::get_playlist_songs,
            commands::add_songs_to_playlist,
            commands::remove_song_from_playlist,
            commands::reorder_playlist_songs,
            commands::get_settings,
            commands::update_settings,
            commands::set_compact_mode,
            commands::toggle_desktop_widget,
            commands::set_desktop_widget_visible,
            commands::is_desktop_widget_visible,
            commands::show_main_window,
            commands::quit_app,
            commands::get_sleep_timer,
            commands::set_sleep_timer_minutes,
            commands::set_sleep_timer_songs,
            commands::cancel_sleep_timer,
            commands::dismiss_sleep_timer_triggered,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Cadence");
}
