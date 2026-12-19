//! The tray icon, its menu and the small tray panel.
//!
//! Dockyard lives in the tray: closing the main window hides it, and Quit is
//! in the tray menu. A left click opens the panel, a small frameless window
//! beside the icon that hides again when it loses focus. Linux tray icons do
//! not report clicks, so the menu also opens the panel.

use crate::server::{ServerManager, ServerStatus};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

pub const PANEL: &str = "tray";
const PANEL_SIZE: (f64, f64) = (340.0, 452.0);

/// When the panel last hid because it lost focus. Clicking the icon while
/// the panel is open first blurs it; that click must not open it again.
static LAST_BLUR_HIDE: Mutex<Option<Instant>> = Mutex::new(None);

pub fn setup(app: &AppHandle, server: &ServerManager) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Dockyard", true, None::<&str>)?;
    let panel = MenuItem::with_id(app, "panel", "Show quick panel", true, None::<&str>)?;
    let stop = MenuItem::with_id(app, "stop", "Stop server", false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Dockyard", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &panel, &stop, &separator, &quit])?;

    let mut builder = TrayIconBuilder::with_id("dockyard")
        .tooltip("Dockyard: server stopped")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "panel" => toggle_panel(app, None),
            "stop" => {
                app.state::<crate::commands::AppState>().server.stop();
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                position,
                ..
            } = event
            {
                toggle_panel(tray.app_handle(), Some(position));
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    let tray = builder.build(app)?;

    // Keep the tooltip and the Stop item in step with the server.
    let (sender, receiver) = std::sync::mpsc::channel::<ServerStatus>();
    server.listen_status(sender);
    std::thread::Builder::new()
        .name("tray status".into())
        .spawn(move || {
            for status in receiver {
                let (tooltip, can_stop) = describe(&status);
                let _ = tray.set_tooltip(Some(tooltip));
                let _ = stop.set_enabled(can_stop);
            }
        })?;
    Ok(())
}

fn describe(status: &ServerStatus) -> (String, bool) {
    match status {
        ServerStatus::Stopped => ("Dockyard: server stopped".into(), false),
        ServerStatus::Starting { model, .. } => {
            (format!("Dockyard: starting {}", model.name), true)
        }
        ServerStatus::Running { model, .. } => (
            format!("Dockyard: serving {} on port {}", model.name, model.port),
            true,
        ),
        ServerStatus::Stopping { model } => (format!("Dockyard: stopping {}", model.name), false),
        ServerStatus::Crashed { model, .. } => (
            format!("Dockyard: {} stopped unexpectedly", model.name),
            false,
        ),
    }
}

/// Window behaviour that makes Dockyard a tray app: closing the main window
/// hides it, and the panel hides when focus moves elsewhere.
pub fn on_window_event(window: &tauri::Window, event: &WindowEvent) {
    match (window.label(), event) {
        ("main", WindowEvent::CloseRequested { api, .. }) => {
            api.prevent_close();
            let _ = window.hide();
        }
        (PANEL, WindowEvent::Focused(false)) => {
            if let Ok(mut last) = LAST_BLUR_HIDE.lock() {
                *last = Some(Instant::now());
            }
            let _ = window.hide();
        }
        _ => {}
    }
}

pub fn show_main(app: &AppHandle) {
    if let Some(panel) = app.get_webview_window(PANEL) {
        let _ = panel.hide();
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn toggle_panel(app: &AppHandle, at: Option<PhysicalPosition<f64>>) {
    let recently_hidden = LAST_BLUR_HIDE
        .lock()
        .ok()
        .and_then(|last| *last)
        .is_some_and(|when| when.elapsed() < Duration::from_millis(300));
    let Some(panel) = panel(app) else { return };
    if panel.is_visible().unwrap_or(false) || recently_hidden {
        let _ = panel.hide();
        return;
    }
    place(app, &panel, at);
    let _ = panel.show();
    let _ = panel.set_focus();
}

fn panel(app: &AppHandle) -> Option<WebviewWindow> {
    if let Some(window) = app.get_webview_window(PANEL) {
        return Some(window);
    }
    WebviewWindowBuilder::new(app, PANEL, WebviewUrl::App("index.html".into()))
        .title("Dockyard")
        .inner_size(PANEL_SIZE.0, PANEL_SIZE.1)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .build()
        .ok()
}

/// Puts the panel beside the tray icon: above it when the taskbar is at the
/// bottom, below it when the bar is at the top, kept inside the screen.
fn place(app: &AppHandle, panel: &WebviewWindow, at: Option<PhysicalPosition<f64>>) {
    let size = panel
        .outer_size()
        .unwrap_or(PhysicalSize::new(PANEL_SIZE.0 as u32, PANEL_SIZE.1 as u32));
    let (w, h) = (i64::from(size.width), i64::from(size.height));
    let monitor = match at {
        Some(p) => app.monitor_from_point(p.x, p.y).ok().flatten(),
        None => app.primary_monitor().ok().flatten(),
    };
    let Some(monitor) = monitor else {
        let _ = panel.center();
        return;
    };
    let area = monitor.work_area();
    let (left, top) = (i64::from(area.position.x), i64::from(area.position.y));
    let (right, bottom) = (
        left + i64::from(area.size.width),
        top + i64::from(area.size.height),
    );
    let gap = 12;
    let (x, y) = match at {
        Some(p) => {
            let (px, py) = (p.x as i64, p.y as i64);
            let y = if py > top + (bottom - top) / 2 {
                py - h - gap
            } else {
                py + gap
            };
            (px - w / 2, y)
        }
        // From the menu: the corner where tray icons usually live.
        None => (right - w - gap, bottom - h - gap),
    };
    let x = x.clamp(left + gap, (right - w - gap).max(left));
    let y = y.clamp(top + gap, (bottom - h - gap).max(top));
    let _ = panel.set_position(PhysicalPosition::new(x as i32, y as i32));
}
