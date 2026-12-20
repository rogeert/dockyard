//! The tray icon, its menu and the small tray panel.
//!
//! Dockyard lives in the tray: closing the main window hides it, and Quit is
//! in the tray menu. A left click opens the panel, a small frameless window
//! beside the icon that hides again when it loses focus. Linux tray icons do
//! not report clicks, so the menu also opens the panel. Where no tray can be
//! created, closing the main window quits as usual.

use crate::server::{ServerManager, ServerStatus, Serving, TrayInfo};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, LogicalPosition, Manager, PhysicalPosition, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

pub const PANEL: &str = "tray";
/// Logical size; scaled to the monitor the panel opens on.
const PANEL_SIZE: (f64, f64) = (340.0, 452.0);
/// Sent to the main window when it is hidden or shown, so it can stop live
/// work nobody sees.
pub const VISIBILITY: &str = "window-visibility";

/// Whether a tray icon exists; without one, closing the window must quit.
static TRAY_READY: AtomicBool = AtomicBool::new(false);
/// Whether the panel was open when the mouse went down on the icon. That
/// press blurs and hides the panel; its release must not open it again.
static OPEN_ON_PRESS: AtomicBool = AtomicBool::new(false);

/// Builds the tray. A failure (no appindicator library on Linux, say) is
/// reported and Dockyard carries on as a normal windowed app.
pub fn setup(app: &AppHandle, server: &ServerManager) {
    match build(app, server) {
        Ok(()) => TRAY_READY.store(true, Ordering::SeqCst),
        Err(e) => eprintln!("Dockyard: the tray icon could not be created: {e}"),
    }
}

fn build(app: &AppHandle, server: &ServerManager) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Dockyard", true, None::<&str>)?;
    let panel = MenuItem::with_id(app, "panel", "Show quick panel", true, None::<&str>)?;
    let stop = MenuItem::with_id(app, "stop", "Stop server", false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Dockyard", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &panel, &stop, &separator, &quit])?;

    // Created now, hidden, so its page has loaded by the first click.
    create_panel(app)?;

    let mut builder = TrayIconBuilder::with_id("dockyard")
        .tooltip("Dockyard: server stopped")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "panel" => show_panel(app, None),
            "stop" => {
                app.state::<crate::commands::AppState>().server.stop();
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state,
                position,
                rect,
                ..
            } = event
            else {
                return;
            };
            let app = tray.app_handle();
            let visible = app
                .get_webview_window(PANEL)
                .and_then(|p| p.is_visible().ok())
                .unwrap_or(false);
            match button_state {
                MouseButtonState::Down => OPEN_ON_PRESS.store(visible, Ordering::SeqCst),
                MouseButtonState::Up => {
                    if OPEN_ON_PRESS.swap(false, Ordering::SeqCst) || visible {
                        hide_panel(app);
                    } else {
                        show_panel(
                            app,
                            Some(Anchor {
                                click: position,
                                icon: rect,
                            }),
                        );
                    }
                }
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    let tray = builder.build(app)?;

    // Keep the tooltip and the Stop item in step with the server.
    let (sender, receiver) = std::sync::mpsc::channel::<TrayInfo>();
    server.listen_status(sender);
    std::thread::Builder::new()
        .name("tray status".into())
        .spawn(move || {
            for info in receiver {
                let (tooltip, can_stop) = describe(&info);
                let _ = tray.set_tooltip(Some(tooltip));
                let _ = stop.set_enabled(can_stop);
            }
        })?;
    Ok(())
}

fn describe(info: &TrayInfo) -> (String, bool) {
    match &info.status {
        ServerStatus::Stopped => ("Dockyard: server stopped".into(), false),
        ServerStatus::Starting { model, .. } => {
            (format!("Dockyard: starting {}", model.label()), true)
        }
        ServerStatus::Running { model, .. } => {
            let what = match &model.serving {
                Serving::Single { name, .. } => name.clone(),
                Serving::Router => match info.loaded.as_slice() {
                    [] => "all models, none loaded".into(),
                    [one] => format!("all models, {one} loaded"),
                    many => format!("all models, {} loaded", many.len()),
                },
            };
            (
                format!("Dockyard: serving {what} on port {}", model.port),
                true,
            )
        }
        ServerStatus::Stopping { model } => {
            (format!("Dockyard: stopping {}", model.label()), false)
        }
        ServerStatus::Crashed { model, .. } => (
            format!("Dockyard: {} stopped unexpectedly", model.label()),
            false,
        ),
    }
}

/// Window behaviour that makes Dockyard a tray app: closing the main window
/// hides it, and the panel hides when focus moves elsewhere.
pub fn on_window_event(window: &tauri::Window, event: &WindowEvent) {
    match (window.label(), event) {
        ("main", WindowEvent::CloseRequested { api, .. }) if TRAY_READY.load(Ordering::SeqCst) => {
            api.prevent_close();
            let _ = window.hide();
            let _ = window.emit_to("main", VISIBILITY, false);
        }
        (PANEL, WindowEvent::Focused(false)) => {
            let _ = window.hide();
        }
        _ => {}
    }
}

pub fn show_main(app: &AppHandle) {
    hide_panel(app);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        let _ = window.emit_to("main", VISIBILITY, true);
    }
}

/// The main window is created hidden. Show it, unless the start-at-login
/// entry opened Dockyard: then it stays in the tray. Without a tray the
/// window would be unreachable, so it is shown anyway.
pub fn show_main_at_start(app: &AppHandle, at_login: bool) {
    if at_login && TRAY_READY.load(Ordering::SeqCst) {
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn hide_panel(app: &AppHandle) {
    if let Some(panel) = app.get_webview_window(PANEL) {
        let _ = panel.hide();
    }
}

fn create_panel(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    if let Some(window) = app.get_webview_window(PANEL) {
        return Ok(window);
    }
    WebviewWindowBuilder::new(app, PANEL, WebviewUrl::App("index.html".into()))
        .title("Dockyard")
        .inner_size(PANEL_SIZE.0, PANEL_SIZE.1)
        .resizable(false)
        .decorations(false)
        // Transparent, so the page can round its corners; macOS draws its
        // shadow around the rounded shape, Windows would draw a square one.
        .transparent(true)
        .shadow(cfg!(target_os = "macos"))
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .build()
}

/// Where the tray icon was clicked, and the icon's own rectangle.
#[derive(Clone, Copy)]
struct Anchor {
    click: PhysicalPosition<f64>,
    icon: tauri::Rect,
}

fn show_panel(app: &AppHandle, at: Option<Anchor>) {
    let Ok(panel) = create_panel(app) else { return };
    place(app, &panel, at);
    let _ = panel.show();
    let _ = panel.set_focus();
}

/// Puts the panel against the tray icon: right under it when the bar is at
/// the top (macOS, some Linux desktops), above it when the bar is at the
/// bottom, beside it when the bar is on a side, kept inside the screen.
fn place(app: &AppHandle, panel: &WebviewWindow, at: Option<Anchor>) {
    let monitor = match at {
        Some(a) => monitor_at(app, a.click),
        None => None,
    }
    .or_else(|| app.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else {
        let _ = panel.center();
        return;
    };
    // The size the panel will have on this monitor, whatever its scale.
    let scale = monitor.scale_factor();
    let (w, h) = (
        (PANEL_SIZE.0 * scale).round() as i64,
        (PANEL_SIZE.1 * scale).round() as i64,
    );
    let area = monitor.work_area();
    let (left, top) = (i64::from(area.position.x), i64::from(area.position.y));
    let (right, bottom) = (
        left + i64::from(area.size.width),
        top + i64::from(area.size.height),
    );
    let gap = (12.0 * scale).round() as i64;
    // Close to the icon, as a menu would be: under a top menu bar the panel
    // hangs from the bar's bottom edge, as the system's own panels do.
    let near = (6.0 * scale).round() as i64;
    let drop = (2.0 * scale).round() as i64;
    let (x, y) = match at {
        Some(a) => {
            let (px, py) = (a.click.x as i64, a.click.y as i64);
            // The icon's rectangle, when it is believable: some systems
            // report none, or the whole bar's (seen on notched MacBooks),
            // which would put the panel mid-screen. The click is always
            // on the icon, so fall back to it.
            let (cx, cy, itop, ibottom) = match icon_bounds(&a.icon, scale) {
                Some((ix, iy, iw, ih))
                    if iw <= (200.0 * scale) as i64
                        && ih <= (100.0 * scale) as i64
                        && (ix..=ix + iw).contains(&px)
                        && (iy..=iy + ih).contains(&py) =>
                {
                    (ix + iw / 2, iy + ih / 2, iy, iy + ih)
                }
                _ => (px, py, py, py),
            };
            if cx < left || cx > right {
                let x = if cx < left {
                    left + gap
                } else {
                    right - w - gap
                };
                (x, cy - h / 2)
            } else if cy > top + (bottom - top) / 2 {
                (cx - w / 2, itop.min(bottom) - h - near)
            } else {
                // A top bar ends where the work area starts: hang from it.
                (cx - w / 2, ibottom.max(top) + drop)
            }
        }
        // From the menu: the corner where tray icons usually live.
        None => (right - w - gap, bottom - h - gap),
    };
    let x = x.clamp(left + near, (right - w - near).max(left));
    let y = y.clamp(top, (bottom - h).max(top));
    // Logical, so the move does not depend on the scale the hidden panel
    // believes it has; macOS converts physical positions with the window's
    // own factor, which is not the monitor's until it has been shown there.
    let _ = panel.set_position(LogicalPosition::new(x as f64 / scale, y as f64 / scale));
}

/// The monitor holding a point in physical pixels. Not `monitor_from_point`:
/// on macOS it reads the point as logical, so on a Retina screen a click in
/// the menu bar lands past the screen's edge and finds no monitor.
fn monitor_at(app: &AppHandle, point: PhysicalPosition<f64>) -> Option<tauri::Monitor> {
    app.available_monitors().ok()?.into_iter().find(|m| {
        let (pos, size) = (m.position(), m.size());
        let (x, y) = (f64::from(pos.x), f64::from(pos.y));
        (x..x + f64::from(size.width)).contains(&point.x)
            && (y..y + f64::from(size.height)).contains(&point.y)
    })
}

/// The icon's bounds in physical pixels as x, y, width and height, or None
/// when the platform reported an empty rectangle.
fn icon_bounds(rect: &tauri::Rect, scale: f64) -> Option<(i64, i64, i64, i64)> {
    let pos = rect.position.to_physical::<f64>(scale);
    let size = rect.size.to_physical::<f64>(scale);
    (size.width > 0.0 && size.height > 0.0).then_some((
        pos.x as i64,
        pos.y as i64,
        size.width as i64,
        size.height as i64,
    ))
}
