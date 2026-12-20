//! llama-server's router mode: one process that lists every installed model
//! and loads the one each request names, unloading the least recently used.
//!
//! Dockyard writes the router a preset file with one section per model, so
//! the names apps see match single-model mode (the file name without shard
//! suffix) and a sharded model counts once. Hugging Face's cache is hidden
//! by pointing `LLAMA_CACHE` at an empty folder.

use super::flags::LaunchOptions;
use super::presets::ModelPreset;
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

/// One model the router can serve.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RouterEntry {
    /// Dockyard's model id: the first file's path in the models folder.
    pub id: String,
    /// The name apps use in the request's `model` field.
    pub alias: String,
    /// The first (or only) file, as a full path.
    pub path: PathBuf,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LoadState {
    Unloaded,
    Loading,
    Loaded,
    Sleeping,
    Failed,
}

impl LoadState {
    /// Whether a process holds the model's files and memory.
    pub fn holds_memory(self) -> bool {
        matches!(self, Self::Loading | Self::Loaded | Self::Sleeping)
    }
}

/// A model as the router reports it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouterModel {
    pub id: String,
    pub alias: String,
    pub state: LoadState,
    /// GPU memory it uses while loaded, in bytes, once the router knows.
    pub gpu_memory: Option<u64>,
}

/// Characters that would break a preset section header or start a comment.
pub fn clean_alias(raw: &str) -> String {
    raw.chars()
        .filter(|c| !c.is_control() && !matches!(c, '[' | ']' | ';' | '#' | '='))
        .collect::<String>()
        .trim()
        .to_owned()
}

/// Names each model by its file stem, as single-model mode does. Two
/// models with the same stem in different folders get their folder too.
pub fn entries(models: impl IntoIterator<Item = (String, String, PathBuf)>) -> Vec<RouterEntry> {
    let models: Vec<(String, String, PathBuf)> = models.into_iter().collect();
    let mut counts: HashMap<String, usize> = HashMap::new();
    for (_, stem, _) in &models {
        *counts.entry(clean_alias(stem)).or_default() += 1;
    }
    let mut taken = HashSet::new();
    let mut out = Vec::new();
    for (id, stem, path) in models {
        let stem = clean_alias(&stem);
        let mut alias = if counts.get(&stem).copied().unwrap_or(0) > 1 {
            let folder = id.rsplit_once('/').map_or("", |(folder, _)| folder);
            clean_alias(&format!("{folder}/{stem}"))
        } else {
            stem
        };
        if alias.is_empty() {
            alias = clean_alias(&id);
        }
        // A path the preset could misread (a line break, a comment mark,
        // spaces at either end) is left out, and so is the name `*`, which
        // presets use for settings shared by every model.
        let printable = path
            .to_str()
            .is_some_and(|p| !p.contains(['\n', '\r', ';', '#']) && p.trim() == p);
        if alias.is_empty() || alias == "*" || !printable || !taken.insert(alias.clone()) {
            continue;
        }
        out.push(RouterEntry { id, alias, path });
    }
    out
}

/// The preset file's text: a shared section with the launch options that a
/// model's own section may override, then one section per model naming its
/// file and holding its preset, keyed by Dockyard's model id.
pub fn preset(
    entries: &[RouterEntry],
    defaults: &LaunchOptions,
    presets: &BTreeMap<String, ModelPreset>,
) -> String {
    let mut text = String::from("; Written by Dockyard; changes are overwritten.\nversion = 1\n");
    text.push_str("\n[*]\n");
    text.push_str(&format!(
        "n-gpu-layers = {}\n",
        String::from(defaults.gpu_layers)
    ));
    if defaults.context_size > 0 {
        text.push_str(&format!("ctx-size = {}\n", defaults.context_size));
    }
    for entry in entries {
        text.push_str(&format!(
            "\n[{}]\nmodel = {}\n",
            entry.alias,
            entry.path.display()
        ));
        if let Some(preset) = presets.get(&entry.id) {
            for (key, value) in preset.ini_lines() {
                text.push_str(&format!("{key} = {value}\n"));
            }
        }
    }
    text
}

/// Writes the preset atomically, so the router never reads half a file.
pub fn write_preset(
    file: &Path,
    entries: &[RouterEntry],
    defaults: &LaunchOptions,
    presets: &BTreeMap<String, ModelPreset>,
) -> std::io::Result<()> {
    let temp = file.with_extension("ini.tmp");
    std::fs::write(&temp, preset(entries, defaults, presets))?;
    std::fs::rename(&temp, file)
}

/// Reads the router's `GET /models` reply. Models it knows from elsewhere
/// are left out: only the preset's names map back to Dockyard's models.
pub fn parse_models(body: &Value, entries: &[RouterEntry]) -> Vec<RouterModel> {
    let by_alias: HashMap<&str, &RouterEntry> =
        entries.iter().map(|e| (e.alias.as_str(), e)).collect();
    let Some(list) = body.get("data").and_then(Value::as_array) else {
        return Vec::new();
    };
    list.iter()
        .filter_map(|item| {
            let alias = item.get("id")?.as_str()?;
            let entry = by_alias.get(alias)?;
            let status = item.get("status");
            let state = match status.and_then(|s| s.get("value")).and_then(Value::as_str) {
                Some("loading") => LoadState::Loading,
                Some("loaded") => LoadState::Loaded,
                Some("sleeping") => LoadState::Sleeping,
                Some("failed") => LoadState::Failed,
                _ if status
                    .and_then(|s| s.get("failed"))
                    .and_then(Value::as_bool)
                    .unwrap_or(false) =>
                {
                    LoadState::Failed
                }
                _ => LoadState::Unloaded,
            };
            let gpu_memory = (state == LoadState::Loaded)
                .then(|| effective_gpu_memory(item))
                .flatten();
            Some(RouterModel {
                id: entry.id.clone(),
                alias: alias.to_owned(),
                state,
                gpu_memory,
            })
        })
        .collect()
}

/// Whether the router's `GET /models` reply shows the model in memory.
/// An unreadable reply counts as yes, to stay on the safe side.
pub fn router_holds(body: &Value, alias: &str) -> bool {
    let Some(list) = body.get("data").and_then(Value::as_array) else {
        return true;
    };
    list.iter()
        .filter(|item| item.get("id").and_then(Value::as_str) == Some(alias))
        .any(|item| {
            matches!(
                item.get("status")
                    .and_then(|s| s.get("value"))
                    .and_then(Value::as_str),
                Some("loading" | "loaded" | "sleeping")
            )
        })
}

fn effective_gpu_memory(item: &Value) -> Option<u64> {
    let devices = item
        .get("memory")?
        .get("effective")?
        .get("devices")?
        .as_array()?;
    let total = devices
        .iter()
        .filter(|d| d.get("kind").and_then(Value::as_str) == Some("device"))
        .map(|d| {
            ["model", "context", "compute"]
                .iter()
                .filter_map(|key| d.get(key).and_then(Value::as_u64))
                .sum::<u64>()
        })
        .sum();
    Some(total)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn model(id: &str, stem: &str) -> (String, String, PathBuf) {
        (id.into(), stem.into(), PathBuf::from(format!("/m/{id}")))
    }

    #[test]
    fn names_models_by_stem_and_separates_duplicates() {
        let list = entries([
            model("Qwen/a/Qwen3-8B-Q6_K.gguf", "Qwen3-8B-Q6_K"),
            model("x/m-Q4.gguf", "m-Q4"),
            model("y/m-Q4.gguf", "m-Q4"),
            model("z/[bad].gguf", "[]"),
        ]);
        let aliases: Vec<&str> = list.iter().map(|e| e.alias.as_str()).collect();
        assert_eq!(aliases, ["Qwen3-8B-Q6_K", "x/m-Q4", "y/m-Q4", "z/bad.gguf"]);
    }

    #[test]
    fn writes_one_section_per_model() {
        let list = entries([model("a/b.gguf", "b")]);
        let text = preset(&list, &LaunchOptions::default(), &BTreeMap::new());
        assert!(text.contains("version = 1"));
        assert!(text.contains("\n[b]\nmodel = /m/a/b.gguf\n"), "{text}");
        assert!(text.contains("\n[*]\nn-gpu-layers = auto\n"), "{text}");
        assert!(!text.contains("ctx-size"));
    }

    #[test]
    fn writes_global_defaults_and_each_models_preset_in_its_own_section() {
        let list = entries([model("a/b.gguf", "b"), model("a/c.gguf", "c")]);
        let defaults = LaunchOptions {
            context_size: 4096,
            ..Default::default()
        };
        let mut presets = BTreeMap::new();
        presets.insert(
            "a/c.gguf".to_owned(),
            ModelPreset {
                context_size: Some(65_536),
                temperature: Some(0.3),
                ..Default::default()
            },
        );
        // A preset for a model that is not listed is ignored.
        presets.insert("gone.gguf".to_owned(), ModelPreset::default());
        let text = preset(&list, &defaults, &presets);
        assert_eq!(
            text,
            "; Written by Dockyard; changes are overwritten.\nversion = 1\n\
             \n[*]\nn-gpu-layers = auto\nctx-size = 4096\n\
             \n[b]\nmodel = /m/a/b.gguf\n\
             \n[c]\nmodel = /m/a/c.gguf\nctx-size = 65536\ntemp = 0.3\n"
        );
    }

    #[test]
    fn reads_states_and_memory_for_known_models_only() {
        let list = entries([model("a/b.gguf", "b"), model("a/c.gguf", "c")]);
        let body = json!({"data": [
            {"id": "b", "status": {"value": "loaded"}, "memory": {"effective": {"devices": [
                {"kind": "device", "model": 100, "context": 20, "compute": 3},
                {"kind": "host", "model": 999}
            ]}}},
            {"id": "c", "status": {"value": "unloaded"}},
            {"id": "ggml-org/other:Q8_0", "status": {"value": "loaded"}}
        ]});
        let models = parse_models(&body, &list);
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].state, LoadState::Loaded);
        assert_eq!(models[0].gpu_memory, Some(123));
        assert_eq!(models[0].id, "a/b.gguf");
        assert_eq!(models[1].state, LoadState::Unloaded);
        assert_eq!(models[1].gpu_memory, None);
    }

    #[test]
    fn leaves_out_paths_a_preset_could_misread() {
        let list = entries([
            ("a/x.gguf".into(), "x".into(), PathBuf::from("/m/C#/x.gguf")),
            (
                "a/y.gguf".into(),
                "y".into(),
                PathBuf::from("/m/a;b/y.gguf"),
            ),
            (
                "a/*.gguf".into(),
                "*".into(),
                PathBuf::from("/m/a/star.gguf"),
            ),
            model("a/ok.gguf", "ok"),
        ]);
        let aliases: Vec<&str> = list.iter().map(|e| e.alias.as_str()).collect();
        assert_eq!(aliases, ["ok"]);
    }

    #[test]
    fn counts_loading_loaded_and_asleep_as_held() {
        let body = json!({"data": [
            {"id": "a", "status": {"value": "sleeping"}},
            {"id": "b", "status": {"value": "unloaded", "failed": true}}
        ]});
        assert!(router_holds(&body, "a"));
        assert!(!router_holds(&body, "b"));
        assert!(!router_holds(&body, "c"));
        assert!(router_holds(&json!({}), "a"));
        assert!(LoadState::Sleeping.holds_memory());
        assert!(!LoadState::Failed.holds_memory());
    }
}
