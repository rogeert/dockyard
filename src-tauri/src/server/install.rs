//! Downloads the pinned llama-server build into Dockyard's data folder when
//! the app came without one (a development checkout, or a damaged install).
//!
//! The build, archive names, sizes and SHA-256 come from the same lock file
//! the release workflow uses, so the download matches what installers ship.
//! The archive is checked before anything is unpacked, unpacked into a
//! staging folder and only then renamed into place, so a failed or cancelled
//! attempt never leaves a half-written server that would be picked up.

use super::locate::EXE;
use crate::downloads::hf;
use crate::error::{AppError, AppResult};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;

const LOCK: &str = include_str!("../../../scripts/llama-server.lock.json");
const RELEASES: &str = "https://github.com/ggml-org/llama.cpp/releases/download";

#[derive(Deserialize)]
struct Lock {
    build: String,
    assets: HashMap<String, Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    size: u64,
    sha256: String,
}

/// Progress of an install, sent to the window that asked for it.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum InstallEvent {
    Downloading { received: u64, total: u64 },
    Unpacking,
}

/// One install at a time: two would share the staging folder.
static INSTALLING: AtomicBool = AtomicBool::new(false);

fn lock() -> AppResult<Lock> {
    serde_json::from_str(LOCK)
        .map_err(|e| AppError::Server(format!("The pinned llama-server list is unreadable: {e}.")))
}

fn root(data_dir: &Path) -> PathBuf {
    data_dir.join("llama-server")
}

/// Where a downloaded server lives: one folder per pinned build, so a newer
/// Dockyard pinning another build downloads it instead of using the old one.
pub fn installed_binary(data_dir: &Path) -> Option<PathBuf> {
    let lock = lock().ok()?;
    Some(root(data_dir).join(lock.build).join(EXE))
}

/// Downloads, checks and unpacks this computer's pinned build.
pub async fn install(data_dir: &Path, progress: impl Fn(InstallEvent)) -> AppResult<PathBuf> {
    if INSTALLING.swap(true, Ordering::SeqCst) {
        return Err(AppError::Server(
            "llama-server is already being downloaded.".into(),
        ));
    }
    let result = run(data_dir, &progress).await;
    INSTALLING.store(false, Ordering::SeqCst);
    result
}

async fn run(data_dir: &Path, progress: &impl Fn(InstallEvent)) -> AppResult<PathBuf> {
    let lock = lock()?;
    let target = env!("DOCKYARD_TARGET");
    let asset = lock.assets.get(target).ok_or_else(|| {
        AppError::Server(format!(
            "No llama-server build is available for this computer ({target})."
        ))
    })?;
    let root = root(data_dir);
    let staging = root.join(".staging");
    if staging.exists() {
        tokio::fs::remove_dir_all(&staging).await.map_err(io)?;
    }
    tokio::fs::create_dir_all(&staging).await.map_err(io)?;

    let archive = staging.join(&asset.name);
    let url = format!("{RELEASES}/{}/{}", lock.build, asset.name);
    let outcome = async {
        download(&url, &archive, asset, progress).await?;
        progress(InstallEvent::Unpacking);
        let dest = root.join(&lock.build);
        let (staging, archive) = (staging.clone(), archive.clone());
        tauri::async_runtime::spawn_blocking(move || unpack(&archive, &staging, &dest))
            .await
            .map_err(|e| AppError::Io(format!("The task stopped unexpectedly: {e}.")))??;
        remove_other_builds(&root, &lock.build);
        Ok(root.join(&lock.build).join(EXE))
    }
    .await;
    let _ = tokio::fs::remove_dir_all(&staging).await;
    outcome
}

async fn download(
    url: &str,
    to: &Path,
    asset: &Asset,
    progress: &impl Fn(InstallEvent),
) -> AppResult<()> {
    let response = hf::client()
        .get(url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|e| AppError::Network(format!("llama-server could not be downloaded: {e}.")))?;
    let mut file = tokio::fs::File::create(to).await.map_err(io)?;
    let mut hasher = Sha256::new();
    let mut received: u64 = 0;
    let mut last = Instant::now();
    let total = asset.size;
    progress(InstallEvent::Downloading { received, total });
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk
            .map_err(|e| AppError::Network(format!("The llama-server download stopped: {e}.")))?;
        received += chunk.len() as u64;
        if received > total {
            return Err(AppError::Network(
                "The llama-server download is larger than expected.".into(),
            ));
        }
        hasher.update(&chunk);
        file.write_all(&chunk).await.map_err(io)?;
        if last.elapsed() >= Duration::from_millis(200) {
            last = Instant::now();
            progress(InstallEvent::Downloading { received, total });
        }
    }
    file.flush().await.map_err(io)?;
    progress(InstallEvent::Downloading { received, total });
    if received != total {
        return Err(AppError::Network(format!(
            "The llama-server download is incomplete ({received} of {total} bytes)."
        )));
    }
    let sha: String = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if !sha.eq_ignore_ascii_case(&asset.sha256) {
        return Err(AppError::Network(
            "The llama-server download failed its checksum, so it was not installed.".into(),
        ));
    }
    Ok(())
}

/// Unpacks with the system's tar (bsdtar on macOS and Windows reads zip as
/// well), keeps the folder that holds the server, and renames it into place.
fn unpack(archive: &Path, staging: &Path, dest: &Path) -> AppResult<()> {
    let unpacked = staging.join("unpacked");
    std::fs::create_dir_all(&unpacked).map_err(io)?;
    let output = std::process::Command::new(tar())
        .arg("-xf")
        .arg(archive)
        .arg("-C")
        .arg(&unpacked)
        .output()
        .map_err(|e| AppError::Io(format!("llama-server could not be unpacked: {e}.")))?;
    if !output.status.success() {
        return Err(AppError::Io(format!(
            "llama-server could not be unpacked: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        )));
    }
    let found = find_dir(&unpacked).ok_or_else(|| {
        AppError::Io("The llama-server download does not contain the server.".into())
    })?;
    // The macOS and Linux archives link libraries through symlinks; copy the
    // files they point to so the folder stands on its own.
    let ready = staging.join("ready");
    copy_tree(&found, &ready)?;
    if dest.exists() {
        std::fs::remove_dir_all(dest).map_err(io)?;
    }
    std::fs::rename(&ready, dest).map_err(io)
}

fn tar() -> PathBuf {
    if cfg!(windows) {
        let system = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
        Path::new(&system).join("System32").join("tar.exe")
    } else {
        PathBuf::from("tar")
    }
}

/// The folder that holds the server binary; archives differ in layout.
fn find_dir(dir: &Path) -> Option<PathBuf> {
    if dir.join(EXE).is_file() {
        return Some(dir.to_path_buf());
    }
    let entries = std::fs::read_dir(dir).ok()?;
    entries
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .find_map(|e| find_dir(&e.path()))
}

/// Copies a folder, following symlinks; permissions come along.
fn copy_tree(from: &Path, to: &Path) -> AppResult<()> {
    std::fs::create_dir_all(to).map_err(io)?;
    for entry in std::fs::read_dir(from).map_err(io)? {
        let entry = entry.map_err(io)?;
        let path = entry.path();
        let target = to.join(entry.file_name());
        // A dangling link is skipped rather than failing the whole install.
        let Ok(meta) = std::fs::metadata(&path) else {
            continue;
        };
        if meta.is_dir() {
            copy_tree(&path, &target)?;
        } else {
            std::fs::copy(&path, &target).map_err(io)?;
        }
    }
    Ok(())
}

/// Builds pinned by an earlier Dockyard are no longer used.
fn remove_other_builds(root: &Path, keep: &str) {
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name != keep && !name.starts_with('.') && entry.file_type().is_ok_and(|t| t.is_dir()) {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

fn io(e: std::io::Error) -> AppError {
    AppError::Io(format!("llama-server could not be installed: {e}."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_lock_file_parses_and_pins_this_target() {
        let lock = lock().unwrap();
        assert!(!lock.build.is_empty());
        if let Some(asset) = lock.assets.get(env!("DOCKYARD_TARGET")) {
            assert!(asset.size > 0);
            assert_eq!(asset.sha256.len(), 64);
            assert!(asset.name.contains(&lock.build));
        }
    }

    #[test]
    fn finds_the_server_in_a_nested_folder_and_copies_through_links() {
        let dir = tempfile::tempdir().unwrap();
        let nested = dir.path().join("build").join("bin");
        std::fs::create_dir_all(&nested).unwrap();
        std::fs::write(nested.join(EXE), b"server").unwrap();
        std::fs::write(nested.join("libggml.1.2.3"), b"lib").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink("libggml.1.2.3", nested.join("libggml.1")).unwrap();

        let found = find_dir(dir.path()).unwrap();
        assert_eq!(found, nested);
        let out = dir.path().join("out");
        copy_tree(&found, &out).unwrap();
        assert_eq!(std::fs::read(out.join(EXE)).unwrap(), b"server");
        #[cfg(unix)]
        {
            let meta = std::fs::symlink_metadata(out.join("libggml.1")).unwrap();
            assert!(meta.is_file());
        }
    }

    #[test]
    fn removes_only_other_builds() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["b1", "b2", ".staging"] {
            std::fs::create_dir_all(dir.path().join(name)).unwrap();
        }
        remove_other_builds(dir.path(), "b2");
        assert!(!dir.path().join("b1").exists());
        assert!(dir.path().join("b2").exists());
        assert!(dir.path().join(".staging").exists());
    }
}

#[cfg(test)]
mod network {
    /// Downloads the real build; run with `cargo test -- --ignored`.
    #[test]
    #[ignore = "downloads the pinned llama-server build"]
    fn installs_the_pinned_build() {
        let dir = tempfile::tempdir().unwrap();
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let binary = runtime
            .block_on(super::install(dir.path(), |_| {}))
            .unwrap();
        assert!(binary.is_file());
        assert_eq!(super::installed_binary(dir.path()), Some(binary.clone()));
        let output = std::process::Command::new(&binary)
            .arg("--version")
            .output()
            .unwrap();
        assert!(output.status.success(), "{output:?}");
    }
}
