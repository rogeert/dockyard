use crate::apikey;
use crate::downloads::{DownloadEvent, DownloadInfo, DownloadManager, hf};
use crate::error::{AppError, AppResult};
use crate::models::{self, DeleteResult, ModelFile, ModelsWatcher, ScanResult};
use crate::origins::OriginStore;
use crate::paths::{ModelsDir, display_path};
use crate::server::{
    self, LaunchExtras, LaunchOptions, RouterEntry, RouterLimits, ServedModel, ServerEvent,
    ServerManager, ServerSnapshot, ServerStatus, Serving,
};
use crate::settings::{self, Settings};
use crate::store;
use crate::system::{SystemMonitor, SystemSample};
use crate::updates::{self, ModelRef, ModelUpdates, UpdateCache};
use crate::usage::UsageStore;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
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
    /// The API key file, in the config folder beside the settings.
    api_key_file: PathBuf,
    usage: UsageStore,
    origins: OriginStore,
    updates_file: PathBuf,
    /// True while a check for model updates runs, so two never overlap.
    checking_updates: AtomicBool,
    /// The launch options the running router was started with. Its preset
    /// file holds them as shared defaults, and rewriting the file with other
    /// values would make llama-server unload models that are in use.
    router_launch: Mutex<Option<LaunchOptions>>,
    playground: crate::playground::Playground,
}

impl AppState {
    pub fn load(
        settings_file: PathBuf,
        default_models_dir: PathBuf,
        server_pid_file: Option<PathBuf>,
        data_dir: PathBuf,
    ) -> Self {
        let settings = settings::load(&settings_file, &default_models_dir);
        let usage = UsageStore::load(data_dir.join("usage.json"));
        let origins = OriginStore::load(data_dir.join("origins.json"));
        let server = ServerManager::new(server_pid_file).with_usage(usage.clone());
        let serving = server.clone();
        let disk = Arc::new(Mutex::new(()));
        let downloads = DownloadManager::new()
            .with_origins(origins.clone())
            .with_disk(Arc::clone(&disk))
            .with_in_use(move |id| model_in_use(&serving, id));
        let config_dir = settings_file
            .parent()
            .map_or_else(PathBuf::new, Path::to_path_buf);
        Self {
            settings_file,
            settings: Mutex::new(settings),
            watcher: Mutex::new(None),
            disk,
            server,
            downloads,
            system: SystemMonitor::new(ServerManager::running_pid),
            api_key_file: config_dir.join("api-key"),
            usage,
            origins,
            updates_file: data_dir.join("model-updates.json"),
            checking_updates: AtomicBool::new(false),
            router_launch: Mutex::new(None),
            playground: crate::playground::Playground::default(),
            data_dir,
        }
    }

    /// A copy of the current settings, or why they could not be read.
    pub fn settings(&self) -> AppResult<Settings> {
        self.lock()?.clone()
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
    settings.prune_presets();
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
    let presets_changed = current
        .as_ref()
        .map_or(true, |old| old.model_presets != settings.model_presets);
    *current = Ok(settings.clone());
    drop(current);
    if presets_changed {
        // A running router picks the new values up for the model's next load.
        refresh_router(&app);
    }
    state.restart_watcher(&app);
    state
        .system
        .set_models_dir(Some(settings.models_dir.clone()));
    // After the save, so a failure here never leaves the entry changed while
    // the settings say otherwise; the next save tries again.
    apply_autostart(&app, settings.general.launch_at_login)?;
    Ok(settings)
}

/// Makes the system's start-at-login entry match the setting. Done here, in
/// Rust, so the webview needs no permission for it.
fn apply_autostart(app: &AppHandle, wanted: bool) -> AppResult<()> {
    use tauri_plugin_autostart::ManagerExt;
    let launcher = app.autolaunch();
    // Turning on again rewrites the entry, which repairs one that points at
    // an old install path; turning off only acts when there is an entry.
    if !wanted && launcher.is_enabled().is_ok_and(|on| !on) {
        return Ok(());
    }
    let outcome = if wanted {
        launcher.enable()
    } else {
        launcher.disable()
    };
    outcome.map_err(|e| {
        AppError::Settings(format!(
            "Dockyard could not {} starting at login: {e}.",
            if wanted { "turn on" } else { "turn off" }
        ))
    })
}

/// Whether the server has the model in memory, for replacing its files. In
/// router mode its last report may be stale, so the model is unloaded and
/// the router asked again, as before a delete. Blocking: call it off the
/// async runtime.
fn model_in_use(server: &ServerManager, id: &str) -> bool {
    if server.is_using(id) {
        // Loaded: the update waits for the person to unload it.
        return true;
    }
    let Some((addr, entries)) = server.router() else {
        // Starting router: its list is not known yet.
        return server.is_router_active();
    };
    let Some(entry) = entries.into_iter().find(|e| e.id == id) else {
        return false;
    };
    let Ok(client) = reqwest::blocking::Client::builder()
        .no_proxy()
        .timeout(std::time::Duration::from_secs(120))
        .build()
    else {
        return true;
    };
    let key = server.api_key();
    let authed = |request: reqwest::blocking::RequestBuilder| match &key {
        Some(key) => request.bearer_auth(key),
        None => request,
    };
    let _ = authed(
        client
            .post(format!("http://{addr}/models/unload?wait=1"))
            .json(&serde_json::json!({ "model": entry.alias })),
    )
    .send();
    let body = authed(client.get(format!("http://{addr}/models")))
        .send()
        .ok()
        .and_then(|r| r.json::<serde_json::Value>().ok());
    body.is_none_or(|body| server::router_holds(&body, &entry.alias))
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
    let usage = state.usage.clone();
    blocking(&state, move || {
        let mut scan = models::scan(&ModelsDir::existing(&dir)?)?;
        for model in &mut scan.models {
            model.last_used = usage.get(&model.id);
        }
        Ok(scan)
    })
    .await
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
        if router_holds(addr, &entry.alias, server.api_key().as_deref()).await {
            return Err(AppError::InvalidInput(
                "This model is in use by an app right now. Try again when it has finished.".into(),
            ));
        }
    } else if server.is_router_active() {
        return Err(AppError::InvalidInput(
            "Wait for the server to finish starting before deleting a model.".into(),
        ));
    }
    let usage = state.usage.clone();
    let origins = state.origins.clone();
    blocking(&state, move || {
        // Checked under the disk lock, which a start also holds, so a start
        // queued behind this delete cannot slip in between.
        if server.is_using(&id) {
            return Err(AppError::InvalidInput(
                "This model is loaded. Unload it or stop the server before deleting it.".into(),
            ));
        }
        let result = models::delete_model(&ModelsDir::existing(&dir)?, &id, &files)?;
        if result.files_deleted > 0 {
            usage.forget(&id);
            let paths: Vec<String> = files.iter().map(|f| f.path.clone()).collect();
            origins.forget(&paths);
        }
        Ok(result)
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

/// Seconds of idleness after which llama-server unloads a model; 0 is off.
/// Applies at the next start: in router mode every model process inherits it
/// and goes to sleep (memory released), waking on the next request.
fn idle_seconds(settings: &Settings) -> u32 {
    settings.general.idle_unload_minutes.saturating_mul(60)
}

fn missing_binary() -> AppError {
    AppError::Server("llama-server is not installed. Download it from the Start button.".into())
}

/// Serves one model, replacing whatever was being served.
#[tauri::command]
pub async fn start_server(
    app: AppHandle,
    state: State<'_, AppState>,
    model_id: String,
) -> AppResult<ServerStatus> {
    start_server_with(&app, &state, model_id).await
}

async fn start_server_with(
    app: &AppHandle,
    state: &AppState,
    model_id: String,
) -> AppResult<ServerStatus> {
    let settings = state.settings()?;
    let binary = server::find_binary(resource_dir(app).as_deref(), &state.data_dir)
        .ok_or_else(missing_binary)?;
    let manager = state.server.clone();
    let dir = settings.models_dir.clone();
    let key_file = state.api_key_file.clone();
    blocking(state, move || {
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
        let api_key = settings
            .server
            .require_api_key
            .then(|| apikey::ensure(&key_file))
            .transpose()?;
        let extras = LaunchExtras {
            api_key_file: api_key.as_ref().map(|_| key_file.as_path()),
            idle_seconds: idle_seconds(&settings),
        };
        // Apps see the file name without its shard suffix, such as
        // "Qwen3-0.6B-Q8_0", instead of a path on this computer.
        let args = server::build_args(
            &display_path(path),
            &model.stem,
            host,
            port,
            &settings.server.launch,
            settings.model_presets.get(&model.id),
            extras,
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
            api_key,
        )
    })
    .await
}

/// The models folder's complete models, for the router's list.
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
    start_router_with(&app, &state).await
}

async fn start_router_with(app: &AppHandle, state: &AppState) -> AppResult<ServerStatus> {
    let settings = state.settings()?;
    let binary = server::find_binary(resource_dir(app).as_deref(), &state.data_dir)
        .ok_or_else(missing_binary)?;
    let manager = state.server.clone();
    let dir = settings.models_dir.clone();
    let data_dir = state.data_dir.clone();
    let key_file = state.api_key_file.clone();
    let launch = settings.server.launch.clone();
    let status = blocking(state, move || {
        let entries = router_entries(&ModelsDir::existing(&dir)?)?;
        if entries.is_empty() {
            return Err(AppError::InvalidInput(
                "There are no complete models to serve yet.".into(),
            ));
        }
        let preset = preset_file(&data_dir);
        server::write_preset(
            &preset,
            &entries,
            &settings.server.launch,
            &settings.model_presets,
        )
        .map_err(|e| AppError::Server(format!("The list of models could not be written: {e}.")))?;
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
        let api_key = settings
            .server
            .require_api_key
            .then(|| apikey::ensure(&key_file))
            .transpose()?;
        let args = server::build_router_args(
            &display_path(preset),
            host,
            port,
            &settings.server.launch,
            RouterLimits {
                max_loaded: router.max_loaded,
                keep_free_mib,
            },
            LaunchExtras {
                api_key_file: api_key.as_ref().map(|_| key_file.as_path()),
                idle_seconds: idle_seconds(&settings),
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
            api_key,
        )?;
        if let Some(note) = cap_note {
            manager.note(note);
        }
        Ok(status)
    })
    .await?;
    if let Ok(mut router_launch) = state.router_launch.lock() {
        *router_launch = Some(launch);
    }
    Ok(status)
}

/// Asks the router afresh whether it holds a model in memory.
async fn router_holds(addr: std::net::SocketAddr, alias: &str, key: Option<&str>) -> bool {
    let Ok(client) = router_client() else {
        return true;
    };
    let mut request = client.get(format!("http://{addr}/models"));
    if let Some(key) = key {
        request = request.bearer_auth(key);
    }
    let Ok(reply) = request.send().await else {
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
    let mut request = router_client()?
        .post(format!("http://{addr}{path}"))
        .json(&serde_json::json!({ "model": alias }));
    if let Some(key) = state.server.api_key() {
        request = request.bearer_auth(key);
    }
    let reply = request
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

/// The models folder or a model's settings changed: give a running router
/// the new list and presets, so a finished download can be served, and new
/// values apply at a model's next load, without a restart. llama-server
/// unloads a loaded model whose own section changed.
pub fn refresh_router(app: &AppHandle) {
    // The watcher can fire before setup has finished.
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let Some((addr, generation)) = state.server.router_run() else {
        return;
    };
    let Ok(dir) = state.models_dir() else { return };
    let Ok(settings) = state.settings() else {
        return;
    };
    let launch = state
        .router_launch
        .lock()
        .ok()
        .and_then(|launch| launch.clone())
        .unwrap_or_else(|| settings.server.launch.clone());
    let presets = settings.model_presets;
    let key = state.server.api_key();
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
                || server::write_preset(&preset, &entries, &launch, &presets).is_err()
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
            let mut request = client.get(format!("http://{addr}/models?reload=1"));
            if let Some(key) = key {
                request = request.bearer_auth(key);
            }
            let _ = request.send();
        }
    });
}

/// Starts the server when Dockyard opens, if the person asked for it. Runs
/// in the background and works with the window hidden; a problem goes to the
/// server log, never to a panic.
pub fn start_server_on_open(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AppState>();
        let Ok(settings) = state.settings() else {
            return;
        };
        if !settings.general.start_server_on_open {
            return;
        }
        let outcome = match settings.server.mode {
            settings::ServeMode::Router => start_router_with(&app, &state).await.map(drop),
            settings::ServeMode::Single => match last_served_model(&state).await {
                Some(id) => start_server_with(&app, &state, id).await.map(drop),
                // Nothing remembered to serve: leave the server stopped.
                None => return,
            },
        };
        if let Err(e) = outcome {
            let message = format!("The server could not be started when Dockyard opened: {e}");
            eprintln!("Dockyard: {message}");
            state.server.note(message);
        }
    });
}

/// The complete model that was used most recently, which is the one
/// single-model mode served last (or a model the router loaded).
async fn last_served_model(state: &AppState) -> Option<String> {
    let dir = state.models_dir().ok()?;
    let usage = state.usage.clone();
    blocking(state, move || {
        let scan = models::scan(&ModelsDir::existing(&dir)?)?;
        Ok(scan
            .models
            .into_iter()
            .filter(|m| m.complete)
            .filter_map(|m| usage.get(&m.id).map(|at| (at, m.id)))
            .max()
            .map(|(_, id)| id))
    })
    .await
    .ok()
    .flatten()
}

/// The API key, or nothing while none has been made. Never creates one.
#[tauri::command]
pub fn get_api_key(state: State<'_, AppState>) -> AppResult<Option<String>> {
    apikey::read(&state.api_key_file)
}

/// Makes a new API key, replacing any old one. A server that is running keeps
/// the old key until it is restarted; Dockyard's own requests keep working
/// meanwhile, and a note in the server output says so.
#[tauri::command]
pub fn regenerate_api_key(state: State<'_, AppState>) -> AppResult<String> {
    let key = apikey::regenerate(&state.api_key_file)?;
    if state.server.api_key().is_some() {
        state.server.note(
            "A new API key was made. The running server still accepts the old one until it is restarted."
                .into(),
        );
    }
    Ok(key)
}

/// The installed, complete models and their files.
fn model_refs(dir: &Path) -> AppResult<Vec<ModelRef>> {
    Ok(models::scan(&ModelsDir::existing(dir)?)?
        .models
        .into_iter()
        .filter(|m| m.complete)
        .map(|m| ModelRef {
            id: m.id,
            files: m.files.into_iter().map(|f| f.path).collect(),
        })
        .collect())
}

/// Newer versions of downloaded models. Returns the saved result; asks
/// Hugging Face first when the last check is over a day old (and checking is
/// on in settings), or when `force` is set. A failed automatic check keeps
/// the saved result; a forced one reports the problem.
#[tauri::command]
pub async fn model_updates(state: State<'_, AppState>, force: bool) -> AppResult<ModelUpdates> {
    let settings = state.settings()?;
    let dir = settings.models_dir.clone();
    let models = blocking(&state, move || model_refs(&dir)).await?;
    let origins = state.origins.all();
    let mut cache: UpdateCache = store::read_or_default(&state.updates_file);
    let now = store::now_ms();
    let due = force || (settings.general.check_model_updates && cache.is_due(now));
    if due && !state.checking_updates.swap(true, Ordering::SeqCst) {
        let repos = updates::repos_to_check(&models, &origins);
        let remote = updates::fetch_remote(&repos, cache.cursor).await;
        state.checking_updates.store(false, Ordering::SeqCst);
        // Read again: an Ignore pressed during the check must survive it.
        let ignored = store::read_or_default::<UpdateCache>(&state.updates_file).ignored;
        cache.ignored = ignored;
        cache.attempted_at = Some(now);
        match remote {
            Ok(fetched) => {
                let fresh = updates::compute(&models, &origins, &fetched.remote);
                cache.updates = updates::merge(&cache.updates, fresh, &fetched.covered);
                cache.cursor = fetched.next_cursor;
                cache.checked_at = Some(now);
            }
            Err(e) if force => {
                let _ = store::write_atomic(&state.updates_file, &cache);
                return Err(e);
            }
            Err(_) => {}
        }
        // The cache is a convenience; a failed write only means asking again.
        let _ = store::write_atomic(&state.updates_file, &cache);
    }
    Ok(updates::visible(&cache, &models, &origins))
}

/// Stops reporting this version of a model. A newer one is still reported.
#[tauri::command]
pub fn ignore_model_update(state: State<'_, AppState>, model_id: String) -> AppResult<()> {
    let mut cache: UpdateCache = store::read_or_default(&state.updates_file);
    if updates::ignore(&mut cache, &model_id) {
        store::write_atomic(&state.updates_file, &cache)
            .map_err(|e| AppError::Io(format!("Your choice could not be saved: {e}.")))?;
    }
    Ok(())
}

/// Queues the new files of an installed model. They download beside the old
/// ones, are checked, and replace them together. Returns the download's id.
#[tauri::command]
pub async fn download_model_update(state: State<'_, AppState>, model_id: String) -> AppResult<u64> {
    let dir = state.models_dir()?;
    let scan_dir = dir.clone();
    let models = blocking(&state, move || model_refs(&scan_dir)).await?;
    let cache: UpdateCache = store::read_or_default(&state.updates_file);
    let update = updates::visible(&cache, &models, &state.origins.all())
        .updates
        .into_iter()
        .find(|u| u.model_id == model_id)
        .ok_or_else(|| {
            AppError::InvalidInput("There is no newer version waiting for this model.".into())
        })?;
    if state.server.is_using(&model_id) {
        return Err(AppError::InvalidInput(format!(
            "Unload {} first: the server has it loaded right now.",
            updates::display_name(&model_id)
        )));
    }
    ModelsDir::create(&dir)?;
    let paths: Vec<String> = update.files.iter().map(|f| f.path.clone()).collect();
    state
        .downloads
        .add_replacing(dir, &update.repo, &paths, &model_id)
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

/// Moves a waiting download up (negative) or down the line.
#[tauri::command]
pub fn move_download(state: State<'_, AppState>, id: u64, delta: i32) {
    state.downloads.move_download(id, delta);
}

/// Starts a waiting download now, even past the usual limit of two at once.
#[tauri::command]
pub fn start_download_now(state: State<'_, AppState>, id: u64) {
    state.downloads.start_now(id);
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

/// Starts a Playground reply and returns its id at once; the reply streams
/// over `on_event`.
#[tauri::command]
pub fn playground_send(
    state: State<'_, AppState>,
    model: Option<String>,
    messages: Vec<crate::playground::ChatMessage>,
    temperature: Option<f32>,
    on_event: Channel<crate::playground::PlaygroundEvent>,
) -> AppResult<u64> {
    let addr = state
        .server
        .endpoint()
        .ok_or_else(|| AppError::Server("Start the server first.".into()))?;
    let body = crate::playground::build_request(model.as_deref(), &messages, temperature)?;
    Ok(state.playground.start(
        addr,
        state.server.api_key(),
        body,
        Box::new(move |event| {
            let _ = on_event.send(event);
        }),
    ))
}

/// Stops a Playground reply. No further events follow, not even `done`.
#[tauri::command]
pub fn playground_cancel(state: State<'_, AppState>, id: u64) {
    state.playground.cancel(id);
}
