mod apikey;
mod chats;
mod commands;
mod downloads;
mod error;
mod models;
mod origins;
mod paths;
mod playground;
mod server;
mod settings;
mod store;
mod system;
mod tray;
mod updates;
mod usage;

/// Passed by the system's start-at-login entry, so Dockyard opens hidden in
/// the tray instead of in front of whatever the person is doing.
const AUTOSTART_ARG: &str = "--autostart";

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // One Dockyard at a time: a second launch shows the running one, so
        // two copies never write the same download or start two servers.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::show_main(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        // Updates come from GitHub Releases, signed with the release key; the
        // webview checks, downloads and restarts through these two plugins.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        // Start at login is switched from Rust (`update_settings`), so the
        // webview is granted nothing for it.
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![AUTOSTART_ARG]),
        ))
        .setup(|app| {
            let paths = app.path();
            let settings_file = paths.app_config_dir()?.join("settings.json");
            // Documents is where people look for big files they own; fall back
            // to home on systems without one.
            let base = paths.document_dir().or_else(|_| paths.home_dir())?;
            let default_models_dir = base.join("Dockyard").join("models");
            let data_dir = paths.app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let state = commands::AppState::load(
                settings_file,
                default_models_dir,
                Some(data_dir.join("llama-server.pid")),
                data_dir.clone(),
            );
            state.restart_watcher(app.handle());
            // A crash of an earlier run may have left a server behind on
            // systems that cannot tie it to Dockyard (macOS).
            if let Some(binary) =
                server::find_binary(paths.resource_dir().ok().as_deref(), &data_dir)
            {
                state.server.clear_leftover(&binary);
            }
            // A panic must not leave llama-server holding RAM and VRAM. No
            // locks here: the panicking thread may hold one.
            let server = state.server.clone();
            let previous = std::panic::take_hook();
            std::panic::set_hook(Box::new(move |info| {
                server.emergency_kill();
                previous(info);
            }));
            tray::setup(app.handle(), &state.server);
            app.manage(state);
            tray::show_main_at_start(
                app.handle(),
                std::env::args().any(|arg| arg == AUTOSTART_ARG),
            );
            commands::start_server_on_open(app.handle());
            Ok(())
        })
        .on_window_event(tray::on_window_event)
        .invoke_handler(tauri::generate_handler![
            chats::list_chats,
            chats::get_chat,
            chats::save_chat,
            chats::rename_chat,
            chats::delete_chat,
            chats::delete_all_chats,
            commands::get_settings,
            commands::update_settings,
            commands::scan_models,
            commands::delete_model,
            commands::delete_partial,
            commands::reveal_model,
            commands::open_models_folder,
            commands::server_connect,
            commands::install_llama_server,
            commands::start_server,
            commands::stop_server,
            commands::export_server_log,
            commands::start_router,
            commands::load_model,
            commands::unload_model,
            commands::playground_send,
            commands::playground_cancel,
            commands::get_api_key,
            commands::regenerate_api_key,
            commands::model_updates,
            commands::ignore_model_update,
            commands::download_model_update,
            commands::move_download,
            commands::start_download_now,
            commands::recommended_models,
            commands::search_models,
            commands::repo_files,
            commands::downloads_connect,
            commands::start_download,
            commands::resume_partial,
            commands::pause_download,
            commands::resume_download,
            commands::cancel_download,
            commands::clear_download,
            commands::system_connect,
            commands::system_disconnect,
            commands::show_main_window,
            commands::quit_app,
            commands::hide_tray_panel,
        ])
        .build(tauri::generate_context!())
        .expect("error while starting Dockyard")
        .run(|app, event| match event {
            tauri::RunEvent::Exit => {
                app.state::<commands::AppState>()
                    .server
                    .stop_and_wait(std::time::Duration::from_secs(3));
            }
            // macOS: clicking the Dock icon brings the hidden window back.
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } => tray::show_main(app),
            _ => {}
        });
}
