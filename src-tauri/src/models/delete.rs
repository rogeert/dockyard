use super::scan::{ScanResult, scan};
use crate::error::{AppError, AppResult};
use crate::paths::ModelsDir;
use serde::Serialize;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteResult {
    pub bytes_freed: u64,
    pub files_deleted: u32,
}

/// Deletes every file of one model. The webview only names the model: the
/// files come from a fresh scan, so a stale or crafted list cannot widen what
/// is deleted.
pub fn delete_model(models: &ModelsDir, id: &str) -> AppResult<DeleteResult> {
    let ScanResult { models: found, .. } = scan(models)?;
    let model = found.into_iter().find(|m| m.id == id).ok_or_else(|| {
        AppError::InvalidInput("That model is no longer in the models folder.".into())
    })?;
    let paths: Vec<(String, u64)> = model
        .files
        .iter()
        .map(|f| (f.path.clone(), f.size))
        .collect();
    let result = delete_files(models, &paths)?;
    remove_empty_folder(models, &model.folder);
    Ok(result)
}

/// Deletes one partial download, found the same way.
pub fn delete_partial(models: &ModelsDir, path: &str) -> AppResult<DeleteResult> {
    let ScanResult { partials, .. } = scan(models)?;
    let partial = partials
        .into_iter()
        .find(|p| p.path == path)
        .ok_or_else(|| {
            AppError::InvalidInput(
                "That partial download is no longer in the models folder.".into(),
            )
        })?;
    let folder = partial
        .path
        .rsplit_once('/')
        .map(|(f, _)| f.to_owned())
        .unwrap_or_default();
    let result = delete_files(models, &[(partial.path, partial.size)])?;
    remove_empty_folder(models, &folder);
    Ok(result)
}

fn delete_files(models: &ModelsDir, files: &[(String, u64)]) -> AppResult<DeleteResult> {
    let mut done = DeleteResult {
        bytes_freed: 0,
        files_deleted: 0,
    };
    for (rel, size) in files {
        let path = models.resolve_entry(Path::new(rel))?;
        let removed = fs::symlink_metadata(&path).and_then(|meta| {
            if meta.is_file() {
                fs::remove_file(&path)
            } else {
                Err(std::io::Error::other("it is not a regular file"))
            }
        });
        if let Err(e) = removed {
            let so_far = if done.files_deleted > 0 {
                format!(
                    " {} of {} files were already deleted.",
                    done.files_deleted,
                    files.len()
                )
            } else {
                String::new()
            };
            return Err(AppError::Io(format!(
                "{rel} could not be deleted: {e}.{so_far}"
            )));
        }
        done.bytes_freed += size;
        done.files_deleted += 1;
    }
    Ok(done)
}

/// Tidies the folder a model came in, such as `publisher/repo`, once it is
/// empty. Never the models folder itself, and never a folder with anything
/// left in it.
fn remove_empty_folder(models: &ModelsDir, folder: &str) {
    let mut current = folder.to_owned();
    while !current.is_empty() {
        let Ok(path) = models.resolve_entry(Path::new(&current)) else {
            return;
        };
        if fs::remove_dir(&path).is_err() {
            return;
        }
        current = current
            .rsplit_once('/')
            .map(|(f, _)| f.to_owned())
            .unwrap_or_default();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn deletes_all_shards_and_the_empty_folders() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("org/repo")).unwrap();
        fs::write(root.join("org/repo/M-00001-of-00002.gguf"), vec![0u8; 10]).unwrap();
        fs::write(root.join("org/repo/M-00002-of-00002.gguf"), vec![0u8; 5]).unwrap();
        fs::write(root.join("keep.gguf"), b"x").unwrap();
        let models = ModelsDir::existing(root).unwrap();

        let result = delete_model(&models, "org/repo/M-00001-of-00002.gguf").unwrap();
        assert_eq!(
            result,
            DeleteResult {
                bytes_freed: 15,
                files_deleted: 2
            }
        );
        assert!(!root.join("org").exists());
        assert!(root.join("keep.gguf").exists());
    }

    #[test]
    fn keeps_folders_that_still_hold_files() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("org")).unwrap();
        fs::write(root.join("org/a.gguf"), b"x").unwrap();
        fs::write(root.join("org/readme.md"), b"x").unwrap();
        let models = ModelsDir::existing(root).unwrap();
        delete_model(&models, "org/a.gguf").unwrap();
        assert!(root.join("org/readme.md").exists());
    }

    #[test]
    fn refuses_ids_that_are_not_scanned_models() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::write(root.join("notes.txt"), b"x").unwrap();
        let models = ModelsDir::existing(root).unwrap();
        for id in ["notes.txt", "../x.gguf", "missing.gguf", ""] {
            assert!(delete_model(&models, id).is_err(), "{id:?}");
        }
        assert!(root.join("notes.txt").exists());
    }

    #[test]
    fn deletes_partial_downloads() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::write(root.join("a.gguf.part"), vec![0u8; 7]).unwrap();
        let models = ModelsDir::existing(root).unwrap();
        assert_eq!(
            delete_partial(&models, "a.gguf.part").unwrap().bytes_freed,
            7
        );
        assert!(delete_partial(&models, "a.gguf.part").is_err());
    }

    #[cfg(windows)]
    #[test]
    fn never_lists_or_deletes_through_a_junction() {
        let dir = tempdir().unwrap();
        let elsewhere = tempdir().unwrap();
        fs::write(elsewhere.path().join("x.gguf"), b"x").unwrap();
        let status = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(dir.path().join("link"))
            .arg(elsewhere.path())
            .output()
            .unwrap();
        assert!(status.status.success());
        let models = ModelsDir::existing(dir.path()).unwrap();
        assert!(scan(&models).unwrap().models.is_empty());
        assert!(delete_model(&models, "link/x.gguf").is_err());
        assert!(elsewhere.path().join("x.gguf").exists());
    }
}
