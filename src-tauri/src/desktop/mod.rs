pub mod power;
#[cfg_attr(not(windows), allow(dead_code, unused_imports))]
pub mod smtc;

use crate::audio::engine::AudioEngine;
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut, ShortcutState};

pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    let _ = set_desktop_widget_visible(app, false);
}

pub fn is_desktop_widget_visible(app: &AppHandle) -> bool {
    app.get_webview_window("widget")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false)
}

pub fn set_desktop_widget_visible(app: &AppHandle, visible: bool) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window("widget") {
        if visible {
            let _ = win.unminimize();
            let _ = win.show();
            return Ok(true);
        } else {
            let _ = win.hide();
            return Ok(false);
        }
    }

    if !visible {
        return Ok(false);
    }

    let mut builder = WebviewWindowBuilder::new(
        app,
        "widget",
        WebviewUrl::App("index.html?view=widget".into()),
    )
    .title("Cadence Widget")
    .inner_size(364.0, 96.0)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true);

    if let Ok(Some(monitor)) = app.primary_monitor() {
        let scale = monitor.scale_factor().max(1.0);
        let area = monitor.work_area();
        let right = (area.position.x as f64 + area.size.width as f64) / scale;
        let bottom = (area.position.y as f64 + area.size.height as f64) / scale;
        builder = builder.position((right - 384.0).max(20.0), (bottom - 116.0).max(20.0));
    }

    builder.build().map_err(|e| format!("Failed to create widget window: {e}"))?;
    Ok(true)
}

pub fn toggle_desktop_widget(app: &AppHandle) -> Result<bool, String> {
    let currently_visible = is_desktop_widget_visible(app);
    set_desktop_widget_visible(app, !currently_visible)
}

pub fn setup_tray(app: &AppHandle, engine: Arc<AudioEngine>) -> Result<(), String> {
    let play_pause = MenuItem::with_id(app, "tray_play_pause", "Play / Pause", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let next = MenuItem::with_id(app, "tray_next", "Next Track", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let prev = MenuItem::with_id(app, "tray_prev", "Previous Track", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let sep1 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let widget = MenuItem::with_id(
        app,
        "tray_widget",
        "Toggle Desktop Widget",
        true,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let show = MenuItem::with_id(app, "tray_show", "Show Cadence", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let sep2 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let quit = MenuItem::with_id(app, "tray_quit", "Quit", true, None::<&str>)
        .map_err(|e| e.to_string())?;

    let menu = Menu::with_items(
        app,
        &[&play_pause, &next, &prev, &sep1, &widget, &show, &sep2, &quit],
    )
    .map_err(|e| e.to_string())?;

    let icon = app
        .default_window_icon()
        .cloned()
        .ok_or_else(|| "Missing default window icon".to_string())?;

    let engine_menu = engine.clone();
    TrayIconBuilder::with_id("cadence-tray")
        .icon(icon)
        .tooltip("Cadence — Local Music Player")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app_handle, event| match event.id.as_ref() {
            "tray_play_pause" => engine_menu.toggle_play_pause(),
            "tray_next" => engine_menu.next_track(),
            "tray_prev" => engine_menu.previous_track(),
            "tray_widget" => {
                let _ = toggle_desktop_widget(app_handle);
            }
            "tray_show" => show_main_window(app_handle),
            "tray_quit" => {
                app_handle.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app_handle = tray.app_handle();
                if let Some(window) = app_handle.get_webview_window("main") {
                    if window.is_visible().unwrap_or(false) {
                        let _ = window.hide();
                    } else {
                        show_main_window(app_handle);
                    }
                }
            }
        })
        .build(app)
        .map_err(|e| e.to_string())?;

    Ok(())
}

pub fn update_tray_tooltip(app: &AppHandle, text: &str) {
    if let Some(tray) = app.tray_by_id("cadence-tray") {
        let _ = tray.set_tooltip(Some(text));
    }
}

pub fn register_media_shortcuts(app: &AppHandle, engine: Arc<AudioEngine>) {
    let shortcuts = [
        (Shortcut::new(None, Code::MediaPlayPause), "play_pause"),
        (Shortcut::new(None, Code::MediaTrackNext), "next"),
        (Shortcut::new(None, Code::MediaTrackPrevious), "prev"),
        (Shortcut::new(None, Code::MediaStop), "stop"),
    ];

    for (shortcut, action) in shortcuts {
        let eng = engine.clone();
        let act = action.to_string();
        if let Err(e) = app.global_shortcut().on_shortcut(shortcut, move |_app, _s, event| {
            if event.state == ShortcutState::Pressed {
                match act.as_str() {
                    "play_pause" => eng.toggle_play_pause(),
                    "next" => eng.next_track(),
                    "prev" => eng.previous_track(),
                    "stop" => eng.stop(),
                    _ => {}
                }
            }
        }) {
            log::warn!("Could not register global media shortcut ({action}): {e}");
        }
    }
}
