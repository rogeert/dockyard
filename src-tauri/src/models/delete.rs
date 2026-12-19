use super::scan::{ModelFile, ScanResult, scan};
use crate::error::{AppError, AppResult};
use crate::paths::ModelsDir;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteResult {
    pub bytes_freed: u64,
    pub files_deleted: u32,
}

/// Deletes every file of one model. The webview names the model and the
/// files the person confirmed; the files are looked up again in a fresh scan
/// and must match exactly, so a model that changed while the dialog was open
/// (a part copied in, a file replaced) is never deleted unseen.
pub fn delete_model(
    models: &ModelsDir,
    id: &str,
    confirmed: &[ModelFile],
) -> AppResult<DeleteResult> {
    let ScanResult { models: found, .. } = scan(models)?;
    let model = found.into_iter().find(|m| m.id == id).ok_or_else(|| {
        AppError::InvalidInput("That model is no longer in the models folder.".into())
    })?;
    if model.files != confirmed {
        return Err(AppError::InvalidInput(
            "The model changed since you opened this. Review it and try again.".into(),
        ));
    }
    let result = delete_files(models, &model.files)?;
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
    let file = ModelFile {
        path: partial.path,
        size: partial.size,
    };
    let result = delete_files(models, std::slice::from_ref(&file))?;
    // The note that says where the download came from goes with it.
    if let Ok(note) = models.resolve_entry(Path::new(&format!("{}.json", file.path))) {
        let _ = fs::remove_file(note);
    }
    remove_empty_folder(models, &folder);
    Ok(result)
}

/// Suffix a file carries between the two phases of a delete. The scan does
/// not list it, so a half-finished delete never shows as a broken model.
const DELETING: &str = ".dockyard-deleting";

/// Deletes all files or none where it can. First every file is renamed
/// aside, which fails up front if one is locked (Windows refuses to rename a
/// file another program holds open); any failure puts the renamed ones back.
/// Only then are the renamed files removed.
fn delete_files(models: &ModelsDir, files: &[ModelFile]) -> AppResult<DeleteResult> {
    let mut moved: Vec<(PathBuf, PathBuf)> = Vec::new();
    for file in files {
        let staged = stage(models, &file.path);
        match staged {
            Ok(pair) => moved.push(pair),
            Err(e) => {
                restore(&moved);
                return Err(AppError::Io(format!(
                    "{} could not be deleted: {e}. Nothing was deleted; close any program using it and try again.",
                    file.path
                )));
            }
        }
    }

    let mut done = DeleteResult {
        bytes_freed: 0,
        files_deleted: 0,
    };
    for (index, ((original, aside), file)) in moved.iter().zip(files).enumerate() {
        if let Err(e) = fs::remove_file(aside) {
            // Put this and every remaining file back under its own name.
            let _ = fs::rename(aside, original);
            restore(&moved[index + 1..]);
            return Err(AppError::Io(format!(
                "{} could not be deleted: {e}. {} of {} files were deleted.",
                file.path,
                done.files_deleted,
                files.len()
            )));
        }
        done.bytes_freed += file.size;
        done.files_deleted += 1;
    }
    Ok(done)
}

fn stage(models: &ModelsDir, rel: &str) -> std::io::Result<(PathBuf, PathBuf)> {
    let path = models
        .resolve_entry(Path::new(rel))
        .map_err(|e| std::io::Error::other(e.to_string()))?;
    if !fs::symlink_metadata(&path)?.is_file() {
        return Err(std::io::Error::other("it is not a regular file"));
    }
    let mut aside = path.clone().into_os_string();
    aside.push(DELETING);
    let aside = PathBuf::from(aside);
    fs::rename(&path, &aside)?;
    Ok((path, aside))
}

fn restore(moved: &[(PathBuf, PathBuf)]) {
    for (original, aside) in moved {
        let _ = fs::rename(aside, original);
    }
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

    fn files_of(models: &ModelsDir, id: &str) -> Vec<ModelFile> {
        scan(models)
            .unwrap()
            .models
            .into_iter()
            .find(|m| m.id == id)
            .unwrap()
            .files
    }

    #[test]
    fn refuses_a_model_that_changed_after_confirming() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::write(root.join("M-00001-of-00003.gguf"), b"a").unwrap();
        fs::write(root.join("M-00002-of-00003.gguf"), b"b").unwrap();
        let models = ModelsDir::existing(root).unwrap();
        let confirmed = files_of(&models, "M-00001-of-00003.gguf");
        // The third part arrives while the dialog is open.
        fs::write(root.join("M-00003-of-00003.gguf"), b"c").unwrap();
        assert!(delete_model(&models, "M-00001-of-00003.gguf", &confirmed).is_err());
        assert!(root.join("M-00001-of-00003.gguf").exists());
        assert!(root.join("M-00003-of-00003.gguf").exists());
    }

    #[test]
    fn a_failure_while_staging_deletes_nothing() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::write(root.join("a.gguf"), b"a").unwrap();
        let models = ModelsDir::existing(root).unwrap();
        let files = vec![
            ModelFile {
                path: "a.gguf".into(),
                size: 1,
            },
            ModelFile {
                path: "missing.gguf".into(),
                size: 1,
            },
        ];
        assert!(delete_files(&models, &files).is_err());
        assert!(root.join("a.gguf").exists());
        assert!(!root.join("a.gguf.dockyard-deleting").exists());
    }

    #[test]
    fn deletes_all_shards_and_the_empty_folders() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("org/repo")).unwrap();
        fs::write(root.join("org/repo/M-00001-of-00002.gguf"), vec![0u8; 10]).unwrap();
        fs::write(root.join("org/repo/M-00002-of-00002.gguf"), vec![0u8; 5]).unwrap();
        fs::write(root.join("keep.gguf"), b"x").unwrap();
        let models = ModelsDir::existing(root).unwrap();

        let confirmed = files_of(&models, "org/repo/M-00001-of-00002.gguf");
        let result = delete_model(&models, "org/repo/M-00001-of-00002.gguf", &confirmed).unwrap();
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
        let confirmed = files_of(&models, "org/a.gguf");
        delete_model(&models, "org/a.gguf", &confirmed).unwrap();
        assert!(root.join("org/readme.md").exists());
    }

    #[test]
    fn refuses_ids_that_are_not_scanned_models() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::write(root.join("notes.txt"), b"x").unwrap();
        let models = ModelsDir::existing(root).unwrap();
        for id in ["notes.txt", "../x.gguf", "missing.gguf", ""] {
            assert!(delete_model(&models, id, &[]).is_err(), "{id:?}");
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
        assert!(delete_model(&models, "link/x.gguf", &[]).is_err());
        assert!(elsewhere.path().join("x.gguf").exists());
    }
}
