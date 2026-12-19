use crate::error::{AppError, AppResult};
use crate::server::LaunchOptions;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::net::IpAddr;
use std::path::{Path, PathBuf};

pub const DEFAULT_PORT: u16 = 8080;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub models_dir: PathBuf,
    #[serde(default)]
    pub server: ServerDefaults,
}

/// Whether apps pick the model (router) or Dockyard serves one (single).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ServeMode {
    Single,
    #[default]
    Router,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RouterSettings {
    /// Most models loaded at once; the least recently used is unloaded.
    pub max_loaded: u32,
    /// The most GPU memory loaded models may use, in MiB; 0 means no cap.
    pub memory_cap_mib: u32,
}

impl Default for RouterSettings {
    fn default() -> Self {
        Self {
            max_loaded: 2,
            memory_cap_mib: 0,
        }
    }
}

pub const MAX_LOADED_LIMIT: u32 = 16;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ServerDefaults {
    /// Loopback unless the person chooses otherwise.
    pub host: IpAddr,
    pub port: u16,
    pub mode: ServeMode,
    pub router: RouterSettings,
    pub launch: LaunchOptions,
}

impl Default for ServerDefaults {
    fn default() -> Self {
        Self {
            host: IpAddr::from([127, 0, 0, 1]),
            port: DEFAULT_PORT,
            mode: ServeMode::default(),
            router: RouterSettings::default(),
            launch: LaunchOptions::default(),
        }
    }
}

impl Settings {
    pub fn with_models_dir(models_dir: PathBuf) -> Self {
        Self {
            models_dir,
            server: ServerDefaults::default(),
        }
    }

    pub fn validate(&self) -> AppResult<()> {
        if !self.models_dir.is_absolute() {
            return Err(AppError::InvalidInput(
                "The models folder must be a full path.".into(),
            ));
        }
        // Ports below 1024 need elevated rights on macOS and Linux.
        if self.server.port < 1024 {
            return Err(AppError::InvalidInput(
                "Choose a port between 1024 and 65535.".into(),
            ));
        }
        let router = &self.server.router;
        if router.max_loaded == 0 || router.max_loaded > MAX_LOADED_LIMIT {
            return Err(AppError::InvalidInput(format!(
                "Keep between 1 and {MAX_LOADED_LIMIT} models loaded at once."
            )));
        }
        if router.memory_cap_mib > 1 << 20 {
            return Err(AppError::InvalidInput(
                "The memory cap is larger than any GPU.".into(),
            ));
        }
        crate::server::validate_launch(&self.server.launch)
    }
}

/// Reads settings, or returns defaults when the file does not exist yet.
/// A file that exists but cannot be parsed is an error rather than silently
/// replaced, so a typo never resets someone's models folder.
pub fn load(file: &Path, default_models_dir: &Path) -> AppResult<Settings> {
    match fs::read(file) {
        Ok(bytes) => {
            let settings: Settings = serde_json::from_slice(&bytes).map_err(|e| {
                AppError::Settings(format!(
                    "The settings file {} is not valid: {e}.",
                    file.display()
                ))
            })?;
            settings.validate()?;
            Ok(settings)
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            Ok(Settings::with_models_dir(default_models_dir.to_path_buf()))
        }
        Err(e) => Err(AppError::Settings(format!(
            "The settings file {} cannot be read: {e}.",
            file.display()
        ))),
    }
}

/// Writes to a temporary file and renames it, so a crash mid-write leaves the
/// previous settings intact.
pub fn save(file: &Path, settings: &Settings) -> AppResult<()> {
    settings.validate()?;
    let save_error =
        |e: std::io::Error| AppError::Settings(format!("Settings could not be saved: {e}."));
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(save_error)?;
    }
    let json = serde_json::to_vec_pretty(settings)
        .map_err(|e| AppError::Settings(format!("Settings could not be saved: {e}.")))?;
    let tmp = file.with_extension("json.tmp");
    // Flush to disk before the rename, or a power cut can leave an empty file.
    let mut out = fs::File::create(&tmp).map_err(save_error)?;
    out.write_all(&json).map_err(save_error)?;
    out.sync_all().map_err(save_error)?;
    drop(out);
    fs::rename(&tmp, file).map_err(save_error)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn missing_file_gives_defaults() {
        let dir = tempdir().unwrap();
        let models = dir.path().join("models");
        let settings = load(&dir.path().join("settings.json"), &models).unwrap();
        assert_eq!(settings, Settings::with_models_dir(models));
        assert_eq!(settings.server.host.to_string(), "127.0.0.1");
    }

    #[test]
    fn round_trips() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("nested/settings.json");
        let mut settings = Settings::with_models_dir(dir.path().join("m"));
        settings.server.port = 9000;
        save(&file, &settings).unwrap();
        assert_eq!(load(&file, Path::new("/unused")).unwrap(), settings);
        assert!(!file.with_extension("json.tmp").exists());
    }

    #[test]
    fn fills_missing_server_fields() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("settings.json");
        let models = serde_json::to_string(dir.path()).unwrap();
        fs::write(&file, format!(r#"{{ "modelsDir": {models} }}"#)).unwrap();
        let settings = load(&file, Path::new("/unused")).unwrap();
        assert_eq!(settings.server, ServerDefaults::default());
    }

    #[test]
    fn corrupt_file_is_an_error_not_a_reset() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("settings.json");
        fs::write(&file, "{ nope").unwrap();
        assert!(matches!(
            load(&file, dir.path()),
            Err(AppError::Settings(_))
        ));
    }

    #[test]
    fn rejects_relative_folder_and_low_port() {
        let mut settings = Settings::with_models_dir(PathBuf::from("models"));
        assert!(settings.validate().is_err());
        settings.models_dir = std::env::temp_dir();
        settings.server.port = 80;
        assert!(settings.validate().is_err());
    }
}
