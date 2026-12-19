use crate::error::{AppError, AppResult};
use crate::models::{self, DeleteResult, ModelFile, ModelsWatcher, ScanResult};
use crate::paths::{ModelsDir, display_path};
use crate::settings::{self, Settings};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, State};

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
}

impl AppState {
    pub fn load(settings_file: PathBuf, default_models_dir: PathBuf) -> Self {
        let settings = settings::load(&settings_file, &default_models_dir);
        Self {
            settings_file,
            settings: Mutex::new(settings),
            watcher: Mutex::new(None),
            disk: Arc::new(Mutex::new(())),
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
    blocking(&state, move || {
        models::delete_model(&ModelsDir::existing(&dir)?, &id, &files)
    })
    .await
}

#[tauri::command]
pub async fn delete_partial(state: State<'_, AppState>, path: String) -> AppResult<DeleteResult> {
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
