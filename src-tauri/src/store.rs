//! Small JSON files in Dockyard's own folders (usage, origins, update
//! cache). A missing or damaged file reads as empty: these files only hold
//! hints, so losing one costs nothing but the hint.

use serde::Serialize;
use serde::de::DeserializeOwned;
use std::io::Write;
use std::path::Path;

pub fn read_or_default<T: DeserializeOwned + Default>(file: &Path) -> T {
    std::fs::read(file)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

/// Writes to a temporary file, flushes it, then renames it over `file`, so
/// a crash mid-write leaves the previous version intact.
pub fn write_atomic<T: Serialize>(file: &Path, value: &T) -> std::io::Result<()> {
    if let Some(parent) = file.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_vec_pretty(value).map_err(std::io::Error::other)?;
    let temp = file.with_extension("json.tmp");
    let mut out = std::fs::File::create(&temp)?;
    out.write_all(&json)?;
    out.sync_all()?;
    drop(out);
    std::fs::rename(&temp, file)
}

pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    #[test]
    fn round_trips_and_survives_damage() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("sub/x.json");
        let mut map = BTreeMap::new();
        map.insert("a".to_owned(), 1u64);
        write_atomic(&file, &map).unwrap();
        assert!(!file.with_extension("json.tmp").exists());
        assert_eq!(read_or_default::<BTreeMap<String, u64>>(&file), map);
        std::fs::write(&file, "{ nope").unwrap();
        assert!(read_or_default::<BTreeMap<String, u64>>(&file).is_empty());
        assert!(read_or_default::<BTreeMap<String, u64>>(&dir.path().join("none")).is_empty());
    }
}
