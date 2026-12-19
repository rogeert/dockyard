use crate::downloads::{DownloadEvent, DownloadInfo, DownloadManager, hf};
use crate::error::{AppError, AppResult};
use crate::models::{self, DeleteResult, ModelFile, ModelsWatcher, ScanResult};
use crate::paths::{ModelsDir, display_path};
use crate::server::{self, ServedModel, ServerEvent, ServerManager, ServerSnapshot, ServerStatus};
use crate::settings::{self, Settings};
use crate::system::{SystemMonitor, SystemSample};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};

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
}

impl AppState {
    pub fn load(
        settings_file: PathBuf,
        default_models_dir: PathBuf,
        server_pid_file: Option<PathBuf>,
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
    if folder_changes && (state.downloads.any_active() || state.server.busy_model_id().is_some()) {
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
    blocking(&state, move || {
        // Checked under the disk lock, which a start also holds, so a start
        // queued behind this delete cannot slip in between.
        if server.busy_model_id().as_deref() == Some(id.as_str()) {
            return Err(AppError::InvalidInput(
                "Stop the server before deleting the model it is serving.".into(),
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
        binary_available: server::find_binary(resource_dir(&app).as_deref()).is_some(),
    }
}

/// Serves one model, replacing whatever was being served.
#[tauri::command]
pub async fn start_server(
    app: AppHandle,
    state: State<'_, AppState>,
    model_id: String,
) -> AppResult<ServerStatus> {
    let settings = state.lock()?.clone()?;
    let binary = server::find_binary(resource_dir(&app).as_deref()).ok_or_else(|| {
        AppError::Server(
            "llama-server is not installed. In development, run bun run fetch:llama.".into(),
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
            ServedModel {
                id: model.id,
                name,
                host,
                port,
            },
        )
    })
    .await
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
pub async fn search_models(query: String) -> AppResult<Vec<hf::SearchHit>> {
    hf::search(&query).await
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

/// From the tray panel: bring the main window forward.
#[tauri::command]
pub fn show_main_window(app: AppHandle) {
    crate::tray::show_main(&app);
}

#[tauri::command]
pub fn hide_tray_panel(app: AppHandle) {
    if let Some(panel) = app.get_webview_window(crate::tray::PANEL) {
        let _ = panel.hide();
    }
}
