use crate::error::{AppError, AppResult};
use crate::paths::{ModelsDir, display_path};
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
    Ok(settings)
}
