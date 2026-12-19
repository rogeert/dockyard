use crate::error::{AppError, AppResult};
use std::fs;
use std::path::{Component, Path, PathBuf};

/// The models folder, canonicalised once. Every path Dockyard writes to or
/// deletes from goes through [`ModelsDir::resolve`], so a crafted name, a `..`
/// or a symlink cannot reach anything outside it.
#[derive(Debug, Clone)]
pub struct ModelsDir {
    root: PathBuf,
}

impl ModelsDir {
    /// Opens an existing folder and checks that Dockyard can write to it.
    pub fn open(path: &Path) -> AppResult<Self> {
        let root = fs::canonicalize(path).map_err(|e| {
            AppError::ModelsFolder(format!(
                "The models folder {} cannot be opened: {e}.",
                path.display()
            ))
        })?;
        if !root.is_dir() {
            return Err(AppError::ModelsFolder(format!(
                "{} is not a folder.",
                path.display()
            )));
        }
        check_writable(&root)?;
        Ok(Self { root })
    }

    /// Creates the folder if needed, then opens it.
    pub fn create(path: &Path) -> AppResult<Self> {
        fs::create_dir_all(path).map_err(|e| {
            AppError::ModelsFolder(format!(
                "The models folder {} cannot be created: {e}.",
                path.display()
            ))
        })?;
        Self::open(path)
    }

    /// Opens an existing folder for reading without the write probe, which
    /// would otherwise wake the folder watcher on every scan.
    pub fn existing(path: &Path) -> AppResult<Self> {
        let root = fs::canonicalize(path).map_err(|e| {
            AppError::ModelsFolder(format!(
                "The models folder {} cannot be opened: {e}.",
                path.display()
            ))
        })?;
        if !root.is_dir() {
            return Err(AppError::ModelsFolder(format!(
                "{} is not a folder.",
                path.display()
            )));
        }
        Ok(Self { root })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Resolves an existing entry for deletion without following it: the
    /// parent folder is canonicalised and checked, the last component is
    /// kept as it is. Deleting the result removes a symlink itself, never the
    /// file it points to.
    pub fn resolve_entry(&self, relative: &Path) -> AppResult<PathBuf> {
        let outside = || {
            AppError::OutsideModelsFolder(format!(
                "{} is outside the models folder.",
                relative.display()
            ))
        };
        if !relative
            .components()
            .all(|c| matches!(c, Component::Normal(_)))
        {
            return Err(outside());
        }
        let name = relative.file_name().ok_or_else(outside)?;
        let parent = self.root.join(relative.parent().unwrap_or(Path::new("")));
        let parent = fs::canonicalize(&parent).map_err(|_| outside())?;
        if !parent.starts_with(&self.root) {
            return Err(outside());
        }
        Ok(parent.join(name))
    }

    /// Resolves a path relative to the models folder and proves it stays
    /// inside. The target need not exist yet (a new `.part` file), but its
    /// parent folder must, so the check runs on a canonical path.
    #[cfg_attr(
        not(test),
        expect(
            dead_code,
            reason = "the models scanner and downloads use it from phase 1"
        )
    )]
    pub fn resolve(&self, relative: &Path) -> AppResult<PathBuf> {
        let outside = || {
            AppError::OutsideModelsFolder(format!(
                "{} is outside the models folder.",
                relative.display()
            ))
        };

        // Reject absolute paths, prefixes and `..` before touching the disk.
        if relative.as_os_str().is_empty()
            || !relative
                .components()
                .all(|c| matches!(c, Component::Normal(_) | Component::CurDir))
        {
            return Err(outside());
        }

        let joined = self.root.join(relative);
        let canonical = match fs::canonicalize(&joined) {
            Ok(path) => path,
            Err(_) => {
                // A dangling symlink also fails to canonicalise, but writing
                // through it would create its target outside the folder. Only
                // an entry that truly does not exist may be treated as new.
                match fs::symlink_metadata(&joined) {
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                    _ => return Err(outside()),
                }
                // Not there yet: canonicalise the parent and add the name back.
                let name = joined.file_name().ok_or_else(outside)?;
                let parent = joined.parent().ok_or_else(outside)?;
                let parent = fs::canonicalize(parent).map_err(|e| {
                    AppError::Io(format!(
                        "The folder for {} cannot be opened: {e}.",
                        relative.display()
                    ))
                })?;
                parent.join(name)
            }
        };

        // A symlink inside the folder that leads out of it fails here.
        if canonical.starts_with(&self.root) && canonical != self.root {
            Ok(canonical)
        } else {
            Err(outside())
        }
    }
}

/// `fs::canonicalize` on Windows returns `\\?\C:\...`, which people do not
/// recognise and some programs reject. Use this form for anything shown or
/// stored; comparisons keep using the canonical form.
pub fn display_path(path: PathBuf) -> PathBuf {
    let Some(text) = path.to_str() else {
        return path;
    };
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = text.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        path
    }
}

fn check_writable(root: &Path) -> AppResult<()> {
    let probe = root.join(".dockyard-write-test");
    fs::write(&probe, b"").map_err(|e| {
        AppError::ModelsFolder(format!("Dockyard cannot write to {}: {e}.", root.display()))
    })?;
    // Best effort: a leftover empty probe file is harmless.
    let _ = fs::remove_file(&probe);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn resolves_existing_and_new_files_inside() {
        let dir = tempdir().unwrap();
        fs::create_dir(dir.path().join("qwen")).unwrap();
        fs::write(dir.path().join("qwen/a.gguf"), b"x").unwrap();
        let models = ModelsDir::open(dir.path()).unwrap();

        let existing = models.resolve(Path::new("qwen/a.gguf")).unwrap();
        assert!(existing.starts_with(models.root()));

        let new = models.resolve(Path::new("qwen/b.gguf.part")).unwrap();
        assert_eq!(new, models.root().join("qwen").join("b.gguf.part"));
    }

    #[test]
    fn rejects_escapes() {
        let dir = tempdir().unwrap();
        let models = ModelsDir::open(dir.path()).unwrap();
        for bad in ["", "..", "../x.gguf", "a/../../x.gguf", "."] {
            assert!(
                matches!(
                    models.resolve(Path::new(bad)),
                    Err(AppError::OutsideModelsFolder(_))
                ),
                "{bad:?} should be rejected"
            );
        }
        let absolute = dir.path().join("x.gguf");
        assert!(models.resolve(&absolute).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinks_that_leave_the_folder() {
        let dir = tempdir().unwrap();
        let elsewhere = tempdir().unwrap();
        fs::write(elsewhere.path().join("secret"), b"x").unwrap();
        std::os::unix::fs::symlink(elsewhere.path(), dir.path().join("link")).unwrap();
        let models = ModelsDir::open(dir.path()).unwrap();
        assert!(models.resolve(Path::new("link/secret")).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn rejects_dangling_symlinks() {
        let dir = tempdir().unwrap();
        let elsewhere = tempdir().unwrap();
        std::os::unix::fs::symlink(elsewhere.path().join("new"), dir.path().join("x.part"))
            .unwrap();
        let models = ModelsDir::open(dir.path()).unwrap();
        assert!(models.resolve(Path::new("x.part")).is_err());
    }

    #[test]
    fn resolve_entry_keeps_the_last_component() {
        let dir = tempdir().unwrap();
        fs::create_dir(dir.path().join("m")).unwrap();
        fs::write(dir.path().join("m/a.gguf"), b"x").unwrap();
        let models = ModelsDir::existing(dir.path()).unwrap();
        assert_eq!(
            models.resolve_entry(Path::new("m/a.gguf")).unwrap(),
            models.root().join("m").join("a.gguf")
        );
        for bad in ["", "..", "../x", "m/../../x", "/abs"] {
            assert!(models.resolve_entry(Path::new(bad)).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn display_path_drops_the_verbatim_prefix() {
        assert_eq!(
            display_path(PathBuf::from(r"\\?\C:\Users\me\models")),
            PathBuf::from(r"C:\Users\me\models")
        );
        assert_eq!(
            display_path(PathBuf::from(r"\\?\UNC\server\share\m")),
            PathBuf::from(r"\\server\share\m")
        );
        assert_eq!(
            display_path(PathBuf::from("/home/me/models")),
            PathBuf::from("/home/me/models")
        );
    }

    #[cfg(windows)]
    #[test]
    fn rejects_junctions_that_leave_the_folder() {
        let dir = tempdir().unwrap();
        let elsewhere = tempdir().unwrap();
        fs::write(elsewhere.path().join("secret"), b"x").unwrap();
        // Directory symlinks need a privilege on Windows; junctions do not.
        let status = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(dir.path().join("link"))
            .arg(elsewhere.path())
            .output()
            .unwrap();
        assert!(status.status.success());
        let models = ModelsDir::open(dir.path()).unwrap();
        assert!(models.resolve(Path::new("link/secret")).is_err());
    }

    #[test]
    fn missing_folder_is_a_models_folder_error() {
        let dir = tempdir().unwrap();
        let missing = dir.path().join("nope");
        assert!(matches!(
            ModelsDir::open(&missing),
            Err(AppError::ModelsFolder(_))
        ));
        assert!(ModelsDir::create(&missing).is_ok());
    }
}
