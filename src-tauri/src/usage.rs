//! When each model was last used, for the Models list. Kept in `usage.json`
//! in the app data folder, keyed by model id.

use crate::store;
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};

/// A model stays "in use" for as long as it is loaded; writing the file more
/// than once a minute for that would be noise.
const WRITE_EVERY_MS: u64 = 60_000;

#[derive(Clone)]
pub struct UsageStore {
    inner: Arc<Mutex<Inner>>,
}

struct Inner {
    file: PathBuf,
    last_used: BTreeMap<String, u64>,
}

impl UsageStore {
    pub fn load(file: PathBuf) -> Self {
        let last_used = store::read_or_default(&file);
        Self {
            inner: Arc::new(Mutex::new(Inner { file, last_used })),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn touch(&self, id: &str) {
        self.touch_at(id, store::now_ms());
    }

    pub fn touch_at(&self, id: &str, now: u64) {
        let mut inner = self.lock();
        if inner
            .last_used
            .get(id)
            .is_some_and(|prev| now < prev.saturating_add(WRITE_EVERY_MS))
        {
            return;
        }
        inner.last_used.insert(id.to_owned(), now);
        // A failed write only loses a hint.
        let _ = store::write_atomic(&inner.file, &inner.last_used);
    }

    pub fn get(&self, id: &str) -> Option<u64> {
        self.lock().last_used.get(id).copied()
    }

    pub fn forget(&self, id: &str) {
        let mut inner = self.lock();
        if inner.last_used.remove(id).is_some() {
            let _ = store::write_atomic(&inner.file, &inner.last_used);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_throttles_and_persists() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("usage.json");
        let usage = UsageStore::load(file.clone());
        assert_eq!(usage.get("a/m.gguf"), None);
        usage.touch_at("a/m.gguf", 1_000);
        usage.touch_at("a/m.gguf", 30_000);
        assert_eq!(usage.get("a/m.gguf"), Some(1_000));
        usage.touch_at("a/m.gguf", 61_001);
        assert_eq!(usage.get("a/m.gguf"), Some(61_001));
        let again = UsageStore::load(file);
        assert_eq!(again.get("a/m.gguf"), Some(61_001));
        again.forget("a/m.gguf");
        assert_eq!(again.get("a/m.gguf"), None);
    }
}
