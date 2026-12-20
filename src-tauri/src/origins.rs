//! Where downloaded files came from, in `origins.json` in the app data
//! folder, keyed by the file's path relative to the models folder. Files
//! copied in by hand have no entry and are never checked for updates.

use crate::store;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Origin {
    pub repo: String,
    /// The file's path inside the repository.
    pub path: String,
    /// The checksum the file was verified against.
    pub sha256: String,
    pub size: u64,
    pub downloaded_at: u64,
}

#[derive(Clone)]
pub struct OriginStore {
    inner: Arc<Mutex<Inner>>,
}

struct Inner {
    file: PathBuf,
    map: BTreeMap<String, Origin>,
}

impl OriginStore {
    pub fn load(file: PathBuf) -> Self {
        let map = store::read_or_default(&file);
        Self {
            inner: Arc::new(Mutex::new(Inner { file, map })),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn record(&self, rel: &str, origin: Origin) {
        let mut inner = self.lock();
        inner.map.insert(rel.to_owned(), origin);
        let _ = store::write_atomic(&inner.file, &inner.map);
    }

    pub fn all(&self) -> BTreeMap<String, Origin> {
        self.lock().map.clone()
    }

    pub fn forget(&self, rels: &[String]) {
        let mut inner = self.lock();
        let before = inner.map.len();
        for rel in rels {
            inner.map.remove(rel);
        }
        if inner.map.len() != before {
            let _ = store::write_atomic(&inner.file, &inner.map);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn origin(sha: &str) -> Origin {
        Origin {
            repo: "o/r".into(),
            path: "m.gguf".into(),
            sha256: sha.into(),
            size: 5,
            downloaded_at: 9,
        }
    }

    #[test]
    fn records_replaces_forgets_and_persists() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("origins.json");
        let store = OriginStore::load(file.clone());
        store.record("o/r/m.gguf", origin("a"));
        store.record("o/r/m.gguf", origin("b"));
        assert_eq!(
            OriginStore::load(file.clone()).all()["o/r/m.gguf"].sha256,
            "b"
        );
        store.forget(&["o/r/m.gguf".to_owned()]);
        assert!(OriginStore::load(file).all().is_empty());
    }

    #[test]
    fn serialises_in_camel_case() {
        let json = serde_json::to_value(origin("a")).unwrap();
        assert_eq!(json["downloadedAt"], 9);
    }
}
