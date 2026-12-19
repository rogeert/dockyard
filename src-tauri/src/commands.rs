use crate::downloads::{DownloadEvent, DownloadInfo, DownloadManager, hf};
use crate::error::{AppError, AppResult};
use crate::models::{self, DeleteResult, ModelFile, ModelsWatcher, ScanResult};
use crate::paths::{ModelsDir, display_path};
use crate::server::{
    self, RouterEntry, RouterLimits, ServedModel, ServerEvent, ServerManager, ServerSnapshot,
    ServerStatus, Serving,
};
use crate::settings::{self, Settings};
use crate::system::{SystemMonitor, SystemSample};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, Manager, State};

pub struct AppState {
    settings_file: PathBuf,
    /// Holds the load error when the settings file is corrupt, so the window
    /// still opens and can show it; saving new settings replaces it.
    settings: Mutex<AppResult<Settings>>,
    /// Watches the current models folder; replaced when the folder changes.
    watcher: Mutex<Option<ModelsWatcher>>,
    /// One scan or delete at a time: a burst of watcher events must not start
    /// overlapping walks of a large folder.
    disk: Arc<Mutex<()>>,
    pub server: ServerManager,
    pub downloads: DownloadManager,
    pub system: SystemMonitor,
    /// Dockyard's own data: the router's preset and its empty model cache.
    data_dir: PathBuf,
}

impl AppState {
    pub fn load(
        settings_file: PathBuf,
        default_models_dir: PathBuf,
        server_pid_file: Option<PathBuf>,
        data_dir: PathBuf,
    ) -> Self {
        let settings = settings::load(&settings_file, &default_models_dir);
        Self {
            settings_file,
            settings: Mutex::new(settings),
            watcher: Mutex::new(None),
            disk: Arc::new(Mutex::new(())),
            server: ServerManager::new(server_pid_file),
            downloads: DownloadManager::new(),
            system: SystemMonitor::new(ServerManager::running_pid),
            data_dir,
        }
    }

    pub fn models_dir(&self) -> AppResult<PathBuf> {
        Ok(self.lock()?.clone()?.models_dir)
    }

    /// Starts watching the models folder, replacing any earlier watcher. A
    /// folder that does not exist yet is simply not watched.
    pub fn restart_watcher(&self, app: &AppHandle) {
        let next = self
            .models_dir()
            .ok()
            .filter(|dir| dir.is_dir())
            .and_then(|dir| models::watch(app.clone(), &dir).ok());
        if let Ok(mut watcher) = self.watcher.lock() {
            *watcher = next;
        }
    }

    fn lock(&self) -> AppResult<std::sync::MutexGuard<'_, AppResult<Settings>>> {
        self.settings.lock().map_err(|_| {
            AppError::Settings("Settings are unavailable after an earlier error.".into())
        })
    }
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> AppResult<Settings> {
    state.lock()?.clone()
}

/// Validates and saves new settings. The models folder is created if it does
/// not exist and must be writable before anything is saved.
#[tauri::command]
pub fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    mut settings: Settings,
) -> AppResult<Settings> {
    settings.validate()?;
    // Hold the lock throughout so two saves cannot interleave.
    let mut current = state.lock()?;
    let folder_changes = current
        .as_ref()
        .map_or(true, |old| old.models_dir != settings.models_dir);
    if folder_changes && (state.downloads.any_active() || state.server.is_active()) {
        return Err(AppError::InvalidInput(
            "Stop the server and finish or pause downloads before changing the models folder."
                .into(),
        ));
    }
    if folder_changes {
        // Paused downloads belong to the old folder; they can resume from
        // there via Models if the person switches back.
        state.downloads.forget_inactive();
    }
    // Store the resolved folder without Windows' `\\?\` prefix; ModelsDir
    // canonicalises again whenever it checks a path.
    settings.models_dir = display_path(
        ModelsDir::create(&settings.models_dir)?
            .root()
            .to_path_buf(),
    );
    if current.is_err() {
        // The file on disk failed to load. Keep a copy rather than silently
        // replacing the person's only record of their old settings.
        let _ = std::fs::copy(
            &state.settings_file,
            state.settings_file.with_extension("json.bak"),
        );
    }
    settings::save(&state.settings_file, &settings)?;
    *current = Ok(settings.clone());
    drop(current);
    state.restart_watcher(&app);
    state
        .system
        .set_models_dir(Some(settings.models_dir.clone()));
    Ok(settings)
}

/// Runs file work off the main thread, one job at a time.
async fn blocking<T: Send + 'static>(
    state: &AppState,
    work: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    let disk = Arc::clone(&state.disk);
    tauri::async_runtime::spawn_blocking(move || {
        let _turn = disk.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        work()
    })
    .await
    .map_err(|e| AppError::Io(format!("The task stopped unexpectedly: {e}.")))?
}

#[tauri::command]
pub async fn scan_models(state: State<'_, AppState>) -> AppResult<ScanResult> {
    let dir = state.models_dir()?;
    blocking(&state, move || models::scan(&ModelsDir::existing(&dir)?)).await
}

#[tauri::command]
pub async fn delete_model(
    state: State<'_, AppState>,
    id: String,
    files: Vec<ModelFile>,
) -> AppResult<DeleteResult> {
    let dir = state.models_dir()?;
    let server = state.server.clone();
    // The router loads models on its own, so its last report may be stale:
    // unload this one first (waiting until its process has gone), then ask
    // again right before deleting.
    if let Some((addr, entries)) = server.router()
        && let Some(entry) = entries.into_iter().find(|e| e.id == id)
    {
        let _ = router_action(&state, "/models/unload?wait=1", &id).await;
        if router_holds(addr, &entry.alias).await {
            return Err(AppError::InvalidInput(
                "This model is in use by an app right now. Try again when it has finished.".into(),
            ));
        }
    } else if server.is_router_active() {
        return Err(AppError::InvalidInput(
            "Wait for the server to finish starting before deleting a model.".into(),
        ));
    }
    blocking(&state, move || {
        // Checked under the disk lock, which a start also holds, so a start
        // queued behind this delete cannot slip in between.
        if server.is_using(&id) {
            return Err(AppError::InvalidInput(
                "This model is loaded. Unload it or stop the server before deleting it.".into(),
            ));
        }
        models::delete_model(&ModelsDir::existing(&dir)?, &id, &files)
    })
    .await
}

#[tauri::command]
pub async fn delete_partial(state: State<'_, AppState>, path: String) -> AppResult<DeleteResult> {
    if state.downloads.is_busy(&path) {
        return Err(AppError::InvalidInput(
            "That file is downloading right now. Pause or cancel it first.".into(),
        ));
    }
    let dir = state.models_dir()?;
    blocking(&state, move || {
        models::delete_partial(&ModelsDir::existing(&dir)?, &path)
    })
    .await
}

/// Shows a model's first file in the system file manager.
#[tauri::command]
pub async fn reveal_model(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let dir = state.models_dir()?;
    blocking(&state, move || {
        let models = ModelsDir::existing(&dir)?;
        let found = models::scan(&models)?
            .models
            .into_iter()
            .any(|m| m.id == id);
        if !found {
            return Err(AppError::InvalidInput(
                "That model is no longer in the models folder.".into(),
            ));
        }
        let path = models.resolve_entry(Path::new(&id))?;
        tauri_plugin_opener::reveal_item_in_dir(display_path(path))
            .map_err(|e| AppError::Io(format!("The file manager could not be opened: {e}.")))
    })
    .await
}

/// Opens the models folder in the system file manager.
#[tauri::command]
pub async fn open_models_folder(state: State<'_, AppState>) -> AppResult<()> {
    let dir = state.models_dir()?;
    blocking(&state, move || {
        let models = ModelsDir::existing(&dir)?;
        tauri_plugin_opener::open_path(display_path(models.root().to_path_buf()), None::<&str>)
            .map_err(|e| AppError::Io(format!("The file manager could not be opened: {e}.")))
    })
    .await
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerConnection {
    #[serde(flatten)]
    snapshot: ServerSnapshot,
    /// False when no llama-server build is installed.
    binary_available: bool,
}

fn resource_dir(app: &AppHandle) -> Option<PathBuf> {
    app.path().resource_dir().ok()
}

/// Subscribes the window to server status and output, and returns what it
/// has missed so far.
#[tauri::command]
pub fn server_connect(
    app: AppHandle,
    webview: tauri::Webview,
    state: State<'_, AppState>,
    on_event: Channel<ServerEvent>,
) -> ServerConnection {
    ServerConnection {
        snapshot: state.server.connect(webview.label(), on_event),
        binary_available: server::find_binary(resource_dir(&app).as_deref(), &state.data_dir)
            .is_some(),
    }
}

/// Sent to every window once llama-server has been downloaded.
pub const SERVER_INSTALLED: &str = "llama-server-installed";

/// Downloads the pinned llama-server build when Dockyard has none, with
/// progress on the channel; every window hears when it is ready.
#[tauri::command]
pub async fn install_llama_server(
    app: AppHandle,
    state: State<'_, AppState>,
    on_event: Channel<server::InstallEvent>,
) -> AppResult<()> {
    let data_dir = state.data_dir.clone();
    server::install_binary(&data_dir, |event| {
        let _ = on_event.send(event);
    })
    .await?;
    let _ = app.emit(SERVER_INSTALLED, ());
    Ok(())
}

/// Serves one model, replacing whatever was being served.
#[tauri::command]
pub async fn start_server(
    app: AppHandle,
    state: State<'_, AppState>,
    model_id: String,
) -> AppResult<ServerStatus> {
    let settings = state.lock()?.clone()?;
    let binary =
        server::find_binary(resource_dir(&app).as_deref(), &state.data_dir).ok_or_else(|| {
            AppError::Server(
                "llama-server is not installed. Download it from the Start button.".into(),
            )
        })?;
    let manager = state.server.clone();
    let dir = settings.models_dir.clone();
    blocking(&state, move || {
        let models = ModelsDir::existing(&dir)?;
        let model = models::scan(&models)?
            .models
            .into_iter()
            .find(|m| m.id == model_id)
            .ok_or_else(|| {
                AppError::InvalidInput("That model is no longer in the models folder.".into())
            })?;
        if !model.complete {
            return Err(AppError::InvalidInput(
                "This model is missing parts, so it cannot be served.".into(),
            ));
        }
        let path = models.resolve_entry(Path::new(&model.id))?;
        let host = settings.server.host;
        let port = settings.server.port;
        // Apps see the file name without its shard suffix, such as
        // "Qwen3-0.6B-Q8_0", instead of a path on this computer.
        let args = server::build_args(
            &display_path(path),
            &model.stem,
            host,
            port,
            &settings.server.launch,
        );
        let name = model
            .gguf
            .as_ref()
            .and_then(|g| g.name.clone())
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| model.stem.clone());
        manager.start(
            &binary,
            &args,
            &[],
            ServedModel {
                serving: Serving::Single { id: model.id, name },
                host,
                port,
            },
            Vec::new(),
        )
    })
    .await
}

/// The router's models: every complete model in the folder.
fn router_entries(models: &ModelsDir) -> AppResult<Vec<RouterEntry>> {
    let scan = models::scan(models)?;
    let mut list = Vec::new();
    for model in scan.models.into_iter().filter(|m| m.complete) {
        if let Ok(path) = models.resolve_entry(Path::new(&model.id)) {
            list.push((model.id, model.stem, display_path(path)));
        }
    }
    Ok(server::router_entries(list))
}

fn preset_file(data_dir: &Path) -> PathBuf {
    data_dir.join("router-models.ini")
}

/// Serves every installed model: apps name the one they want, and it is
/// loaded then, unloading the least recently used past the limits.
#[tauri::command]
pub async fn start_router(app: AppHandle, state: State<'_, AppState>) -> AppResult<ServerStatus> {
    let settings = state.lock()?.clone()?;
    let binary =
        server::find_binary(resource_dir(&app).as_deref(), &state.data_dir).ok_or_else(|| {
            AppError::Server(
                "llama-server is not installed. Download it from the Start button.".into(),
            )
        })?;
    let manager = state.server.clone();
    let dir = settings.models_dir.clone();
    let data_dir = state.data_dir.clone();
    blocking(&state, move || {
        let entries = router_entries(&ModelsDir::existing(&dir)?)?;
        if entries.is_empty() {
            return Err(AppError::InvalidInput(
                "There are no complete models to serve yet.".into(),
            ));
        }
        let preset = preset_file(&data_dir);
        server::write_preset(&preset, &entries).map_err(|e| {
            AppError::Server(format!("The list of models could not be written: {e}."))
        })?;
        // An empty cache keeps models from Hugging Face's llama.cpp cache,
        // outside the models folder, off the router's list.
        let cache = data_dir.join("empty-model-cache");
        std::fs::create_dir_all(&cache).map_err(|e| {
            AppError::Server(format!("{} cannot be created: {e}.", cache.display()))
        })?;
        let router = &settings.server.router;
        let gpu_total = (router.memory_cap_mib > 0)
            .then(crate::system::gpu_memory_total_mib)
            .flatten();
        let keep_free_mib = match (router.memory_cap_mib, gpu_total) {
            (0, _) | (_, None) => 0,
            (cap, Some(total)) => total.saturating_sub(u64::from(cap)),
        };
        let cap_note = match (router.memory_cap_mib, gpu_total) {
            (0, _) => None,
            (_, None) => Some(
                "The GPU memory cap is not applied: Dockyard can read GPU memory on NVIDIA cards only."
                    .to_owned(),
            ),
            (cap, Some(total)) => Some(format!(
                "GPU memory cap {cap} MiB of {total} MiB: llama-server keeps {keep_free_mib} MiB free on each GPU."
            )),
        };
        let host = settings.server.host;
        let port = settings.server.port;
        let args = server::build_router_args(
            &display_path(preset),
            host,
            port,
            &settings.server.launch,
            RouterLimits {
                max_loaded: router.max_loaded,
                keep_free_mib,
            },
        );
        let status = manager.start(
            &binary,
            &args,
            &[("LLAMA_CACHE".into(), display_path(cache).into_os_string())],
            ServedModel {
                serving: Serving::Router,
                host,
                port,
            },
            entries,
        )?;
        if let Some(note) = cap_note {
            manager.note(note);
        }
        Ok(status)
    })
    .await
}

/// Asks the router afresh whether it holds a model in memory.
async fn router_holds(addr: std::net::SocketAddr, alias: &str) -> bool {
    let Ok(client) = router_client() else {
        return true;
    };
    let Ok(reply) = client.get(format!("http://{addr}/models")).send().await else {
        return true;
    };
    let Ok(body) = reply.json::<serde_json::Value>().await else {
        return true;
    };
    server::router_holds(&body, alias)
}

fn router_client() -> AppResult<reqwest::Client> {
    reqwest::Client::builder()
        .no_proxy()
        // Unloading waits for the model's process to exit; never forever.
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| AppError::Server(format!("Dockyard cannot reach llama-server: {e}.")))
}

/// Sends the router a load or unload for one of Dockyard's models.
async fn router_action(state: &AppState, path: &str, id: &str) -> AppResult<()> {
    let Some((addr, entries)) = state.server.router() else {
        return Err(AppError::InvalidInput(
            "Start the server for all models first.".into(),
        ));
    };
    let alias = entries
        .into_iter()
        .find(|e| e.id == id)
        .map(|e| e.alias)
        .ok_or_else(|| AppError::InvalidInput("The server does not list this model.".into()))?;
    let reply = router_client()?
        .post(format!("http://{addr}{path}"))
        .json(&serde_json::json!({ "model": alias }))
        .send()
        .await
        .map_err(|e| AppError::Server(format!("llama-server did not answer: {e}.")))?;
    if reply.status().is_success() {
        Ok(())
    } else {
        let text = reply.text().await.unwrap_or_default();
        Err(AppError::Server(format!(
            "llama-server refused: {}",
            text.chars().take(300).collect::<String>()
        )))
    }
}

/// Loads a model ahead of the first request for it.
#[tauri::command]
pub async fn load_model(state: State<'_, AppState>, id: String) -> AppResult<()> {
    router_action(&state, "/models/load", &id).await
}

/// Unloads a model and waits until its memory is released.
#[tauri::command]
pub async fn unload_model(state: State<'_, AppState>, id: String) -> AppResult<()> {
    router_action(&state, "/models/unload?wait=1", &id).await
}

/// The models folder changed: give a running router the new list, so a
/// finished download can be served without a restart.
pub fn refresh_router(app: &AppHandle) {
    // The watcher can fire before setup has finished.
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let Some((addr, generation)) = state.server.router_run() else {
        return;
    };
    let Ok(dir) = state.models_dir() else { return };
    let preset = preset_file(&state.data_dir);
    let server = state.server.clone();
    let disk = Arc::clone(&state.disk);
    std::thread::spawn(move || {
        {
            // The same lock a start holds while it writes the preset.
            let _turn = disk.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            let Ok(entries) = ModelsDir::existing(&dir).and_then(|m| router_entries(&m)) else {
                return;
            };
            if server.router_run().map(|(_, g)| g) != Some(generation)
                || server::write_preset(&preset, &entries).is_err()
                || !server.set_router_entries(generation, entries)
            {
                return;
            }
        }
        if let Ok(client) = reqwest::blocking::Client::builder()
            .timeout(std::time::Duration::from_secs(5))
            .no_proxy()
            .build()
        {
            let _ = client.get(format!("http://{addr}/models?reload=1")).send();
        }
    });
}

#[tauri::command]
pub fn stop_server(state: State<'_, AppState>) -> ServerStatus {
    state.server.stop()
}

#[tauri::command]
pub fn recommended_models() -> Vec<hf::Recommended> {
    hf::recommended()
}

#[tauri::command]
pub async fn search_models(
    query: String,
    sort: Option<hf::SearchSort>,
) -> AppResult<Vec<hf::SearchHit>> {
    hf::search(&query, sort.unwrap_or_default()).await
}

#[tauri::command]
pub async fn repo_files(repo: String) -> AppResult<hf::RepoInfo> {
    hf::repo_files(&repo).await
}

#[tauri::command]
pub fn downloads_connect(
    webview: tauri::Webview,
    state: State<'_, AppState>,
    on_event: Channel<DownloadEvent>,
) -> Vec<DownloadInfo> {
    state.downloads.connect(webview.label(), on_event)
}

/// Queues the chosen files of a repository; sizes and checksums are looked
/// up again in Rust.
#[tauri::command]
pub async fn start_download(
    state: State<'_, AppState>,
    repo: String,
    files: Vec<String>,
) -> AppResult<u64> {
    let dir = state.models_dir()?;
    ModelsDir::create(&dir)?;
    state.downloads.add(dir, &repo, &files).await
}

#[tauri::command]
pub fn resume_partial(state: State<'_, AppState>, path: String) -> AppResult<u64> {
    let dir = state.models_dir()?;
    state.downloads.resume_partial(dir, &path)
}

#[tauri::command]
pub fn pause_download(state: State<'_, AppState>, id: u64) {
    state.downloads.pause(id);
}

#[tauri::command]
pub fn resume_download(state: State<'_, AppState>, id: u64) {
    state.downloads.resume(id);
}

#[tauri::command]
pub fn cancel_download(state: State<'_, AppState>, id: u64) {
    state.downloads.cancel(id);
}

#[tauri::command]
pub fn clear_download(state: State<'_, AppState>, id: u64) {
    state.downloads.clear(id);
}

/// Streams live usage to this window, once a second, until it disconnects.
#[tauri::command]
pub fn system_connect(
    webview: tauri::Webview,
    state: State<'_, AppState>,
    on_event: Channel<SystemSample>,
) {
    state.system.set_models_dir(state.models_dir().ok());
    state.system.connect(webview.label(), on_event);
}

#[tauri::command]
pub fn system_disconnect(webview: tauri::Webview, state: State<'_, AppState>) {
    state.system.disconnect(webview.label());
}

/// Quits from the tray panel, the same way as the tray menu's Quit: the
/// exit handler stops the server first.
#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// From the tray panel: bring the main window forward.
#[tauri::command]
pub fn show_main_window(app: AppHandle, section: Option<String>) {
    crate::tray::show_main(&app);
    // The main window checks the name; anything it does not know is ignored.
    if let Some(section) = section.filter(|s| s.len() <= 32) {
        use tauri::Emitter;
        let _ = app.emit_to("main", "navigate", section);
    }
}

#[tauri::command]
pub fn hide_tray_panel(app: AppHandle) {
    crate::tray::hide_panel(&app);
}

/// Saves the server output to a file the person picks. Returns where it went,
/// or nothing when they cancelled. The dialog runs here, so the webview never
/// names a path to write.
#[tauri::command]
pub async fn export_server_log(
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    let text = state.server.log_text();
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("Save the server output")
            .set_file_name(format!("llama-server-{stamp}.log"))
            .add_filter("Log", &["log", "txt"])
            .blocking_save_file()
    })
    .await
    .map_err(|e| AppError::Io(format!("The save dialog failed: {e}.")))?;
    let Some(path) = picked.and_then(|p| p.into_path().ok()) else {
        return Ok(None);
    };
    std::fs::write(&path, text)
        .map_err(|e| AppError::Io(format!("{} could not be written: {e}.", path.display())))?;
    Ok(Some(display_path(path).display().to_string()))
}
