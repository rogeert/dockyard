use crate::error::{AppError, AppResult};
use crate::paths::ModelsDir;
use crate::settings::{self, Settings};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::State;

pub struct AppState {
    settings_file: PathBuf,
    /// Holds the load error when the settings file is corrupt, so the window
    /// still opens and can show it; saving new settings replaces it.
    settings: Mutex<AppResult<Settings>>,
}

impl AppState {
    pub fn load(settings_file: PathBuf, default_models_dir: PathBuf) -> Self {
        let settings = settings::load(&settings_file, &default_models_dir);
        Self {
            settings_file,
            settings: Mutex::new(settings),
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
pub fn update_settings(state: State<'_, AppState>, mut settings: Settings) -> AppResult<Settings> {
    settings.validate()?;
    // Store the canonical path so later checks compare like with like.
    settings.models_dir = ModelsDir::create(&settings.models_dir)?
        .root()
        .to_path_buf();
    let mut current = state.lock()?;
    settings::save(&state.settings_file, &settings)?;
    *current = Ok(settings.clone());
    Ok(settings)
}
