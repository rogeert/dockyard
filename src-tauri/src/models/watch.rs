use crate::error::{AppError, AppResult};
use notify_debouncer_mini::notify::{self, RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{
    Config, DebounceEventResult, DebouncedEventBatch, Debouncer, new_debouncer_opt,
};
use std::path::Path;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

/// Sent to the webview when files in the models folder change, so it can
/// scan again. It carries no data: the scan is the source of truth.
pub const MODELS_CHANGED: &str = "models-changed";

/// Keeps the watcher alive; dropping it stops watching.
pub struct ModelsWatcher {
    _debouncer: Debouncer<RecommendedWatcher>,
}

pub fn watch(app: AppHandle, dir: &Path) -> AppResult<ModelsWatcher> {
    // Do not follow symlinks: the scan skips them, and following a link to a
    // big tree could exhaust the system's watch limit for nothing.
    let config = Config::default()
        .with_timeout(Duration::from_millis(500))
        .with_notify_config(notify::Config::default().with_follow_symlinks(false));
    let mut debouncer =
        new_debouncer_opt::<_, RecommendedWatcher>(config, move |result: DebounceEventResult| {
            let relevant = match result {
                Ok(DebouncedEventBatch::Events(events)) => events.iter().any(|event| {
                    // Dockyard's write probe and a download's growing .part
                    // file are not changes worth a rescan; the download
                    // reports its own progress and the finished file is.
                    event.path.file_name().is_none_or(|n| {
                        let n = n.to_string_lossy();
                        n != ".dockyard-write-test"
                            && !n.ends_with(".part")
                            && !n.ends_with(".part.json")
                    })
                }),
                Ok(_) => true,
                Err(_) => true,
            };
            if relevant {
                let _ = app.emit(MODELS_CHANGED, ());
                crate::commands::refresh_router(&app);
            }
        })
        .map_err(|e| AppError::Io(format!("The models folder cannot be watched: {e}.")))?;
    debouncer
        .watcher()
        .watch(dir, RecursiveMode::Recursive)
        .map_err(|e| AppError::Io(format!("The models folder cannot be watched: {e}.")))?;
    Ok(ModelsWatcher {
        _debouncer: debouncer,
    })
}
