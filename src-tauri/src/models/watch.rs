use crate::error::{AppError, AppResult};
use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{DebounceEventResult, DebouncedEventBatch, Debouncer, new_debouncer};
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
    let mut debouncer = new_debouncer(
        Duration::from_millis(500),
        move |result: DebounceEventResult| {
            let relevant = match result {
                Ok(DebouncedEventBatch::Events(events)) => events.iter().any(|event| {
                    // The write probe Dockyard itself makes is not a change.
                    event
                        .path
                        .file_name()
                        .is_none_or(|n| n != ".dockyard-write-test")
                }),
                Ok(_) => true,
                Err(_) => true,
            };
            if relevant {
                let _ = app.emit(MODELS_CHANGED, ());
            }
        },
    )
    .map_err(|e| AppError::Io(format!("The models folder cannot be watched: {e}.")))?;
    debouncer
        .watcher()
        .watch(dir, RecursiveMode::Recursive)
        .map_err(|e| AppError::Io(format!("The models folder cannot be watched: {e}.")))?;
    Ok(ModelsWatcher {
        _debouncer: debouncer,
    })
}
