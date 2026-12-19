mod commands;
mod error;
mod models;
mod paths;
mod server;
mod settings;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let paths = app.path();
            let settings_file = paths.app_config_dir()?.join("settings.json");
            // Documents is where people look for big files they own; fall back
            // to home on systems without one.
            let base = paths.document_dir().or_else(|_| paths.home_dir())?;
            let default_models_dir = base.join("Dockyard").join("models");
            let state = commands::AppState::load(settings_file, default_models_dir);
            state.restart_watcher(app.handle());
            // A panic must not leave llama-server holding RAM and VRAM.
            let server = state.server.clone();
            let previous = std::panic::take_hook();
            std::panic::set_hook(Box::new(move |info| {
                server.stop_and_wait(std::time::Duration::from_secs(2));
                previous(info);
            }));
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::update_settings,
            commands::scan_models,
            commands::delete_model,
            commands::delete_partial,
            commands::reveal_model,
            commands::open_models_folder,
            commands::server_connect,
            commands::start_server,
            commands::stop_server,
        ])
        .build(tauri::generate_context!())
        .expect("error while starting Dockyard")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<commands::AppState>()
                    .server
                    .stop_and_wait(std::time::Duration::from_secs(3));
            }
        });
}
