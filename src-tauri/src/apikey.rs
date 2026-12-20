//! The API key for network access, kept in a file `api-key` in the app's
//! config folder. llama-server reads it with `--api-key-file`, so the key is
//! never on a command line (where other programs could read it).

use crate::error::{AppError, AppResult};
use std::io::Write;
use std::path::Path;

const PREFIX: &str = "dk-";
/// 64 symbols, so a random byte masked to six bits picks one without bias.
const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const KEY_CHARS: usize = 32;

fn io_error(e: impl std::fmt::Display) -> AppError {
    AppError::Io(format!("The API key file could not be used: {e}."))
}

/// A new key: `dk-` and 32 URL-safe characters from the system's secure
/// random source (192 bits).
pub fn generate() -> AppResult<String> {
    let mut bytes = [0u8; KEY_CHARS];
    getrandom::fill(&mut bytes).map_err(|e| {
        AppError::Io(format!(
            "The system could not provide random numbers for a key: {e}."
        ))
    })?;
    let mut key = String::from(PREFIX);
    key.extend(
        bytes
            .iter()
            .map(|b| char::from(ALPHABET[usize::from(b & 63)])),
    );
    Ok(key)
}

/// The key in the file, or nothing when there is none yet.
pub fn read(file: &Path) -> AppResult<Option<String>> {
    match std::fs::read_to_string(file) {
        Ok(text) => Ok(text
            .lines()
            .map(str::trim)
            .find(|l| !l.is_empty() && !l.starts_with('#'))
            .map(str::to_owned)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(io_error(e)),
    }
}

/// The existing key, or a new one written to the file.
pub fn ensure(file: &Path) -> AppResult<String> {
    match read(file)? {
        Some(key) => Ok(key),
        None => regenerate(file),
    }
}

/// Replaces the key. The file is written beside the old one and renamed, so
/// a running llama-server never reads half a key.
pub fn regenerate(file: &Path) -> AppResult<String> {
    let key = generate()?;
    if let Some(parent) = file.parent() {
        std::fs::create_dir_all(parent).map_err(io_error)?;
    }
    let temp = file.with_extension("tmp");
    // A leftover could have looser permissions, which `mode` ignores when the
    // file already exists; always start from a fresh one.
    let _ = std::fs::remove_file(&temp);
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        // Only the owner may read it.
        options.mode(0o600);
    }
    let mut out = options.open(&temp).map_err(io_error)?;
    out.write_all(format!("{key}\n").as_bytes())
        .map_err(io_error)?;
    out.sync_all().map_err(io_error)?;
    drop(out);
    std::fs::rename(&temp, file).map_err(io_error)?;
    Ok(key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_are_prefixed_url_safe_and_different() {
        let a = generate().unwrap();
        let b = generate().unwrap();
        assert_ne!(a, b);
        assert_eq!(a.len(), PREFIX.len() + KEY_CHARS);
        assert!(a.starts_with("dk-"));
        assert!(
            a[PREFIX.len()..]
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        );
    }

    #[test]
    fn get_creates_nothing_but_ensure_and_regenerate_do() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("cfg/api-key");
        assert_eq!(read(&file).unwrap(), None);
        assert!(!file.exists());
        let first = ensure(&file).unwrap();
        assert_eq!(read(&file).unwrap(), Some(first.clone()));
        assert_eq!(ensure(&file).unwrap(), first);
        let second = regenerate(&file).unwrap();
        assert_ne!(first, second);
        assert_eq!(read(&file).unwrap(), Some(second));
        assert!(!file.with_extension("tmp").exists());
    }

    #[cfg(unix)]
    #[test]
    fn the_file_is_private_to_the_owner() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("api-key");
        regenerate(&file).unwrap();
        let mode = std::fs::metadata(&file).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }

    #[test]
    fn comments_and_blank_lines_are_skipped() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("api-key");
        std::fs::write(&file, "# note\n\n  dk-abc  \n").unwrap();
        assert_eq!(read(&file).unwrap(), Some("dk-abc".into()));
    }

    #[test]
    fn a_stale_temp_file_is_not_reused() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("api-key");
        std::fs::write(file.with_extension("tmp"), "dk-stale").unwrap();
        let key = regenerate(&file).unwrap();
        assert_eq!(read(&file).unwrap(), Some(key));
        assert!(!file.with_extension("tmp").exists());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::write(file.with_extension("tmp"), "x").unwrap();
            std::fs::set_permissions(
                file.with_extension("tmp"),
                std::fs::Permissions::from_mode(0o644),
            )
            .unwrap();
            regenerate(&file).unwrap();
            let mode = std::fs::metadata(&file).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
    }
}
