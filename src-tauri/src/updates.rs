//! Newer versions of downloaded models. A file Dockyard downloaded has an
//! origin (repository, path, checksum). Comparing that checksum with the one
//! Hugging Face reports now shows whether the author has replaced the file.
//! Files copied in by hand have no origin and are never checked.

use crate::downloads::hf::{self, RepoFile};
use crate::error::AppResult;
use crate::origins::Origin;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// How often the check runs on its own.
pub const CHECK_EVERY_MS: u64 = 24 * 60 * 60 * 1000;
/// After a failed automatic check, wait this long before trying again.
const RETRY_AFTER_MS: u64 = 60 * 60 * 1000;
/// Hugging Face limits anonymous requests; a library this big is not
/// checked in one go.
pub const MAX_REPOS: usize = 60;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelUpdate {
    pub model_id: String,
    pub repo: String,
    /// The files that changed, with their new size and checksum.
    pub files: Vec<RepoFile>,
    pub total_size: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_modified: Option<String>,
}

/// What the webview gets.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelUpdates {
    pub checked_at: Option<u64>,
    pub updates: Vec<ModelUpdate>,
}

/// The last result and what the person chose to ignore, in
/// `model-updates.json`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UpdateCache {
    pub checked_at: Option<u64>,
    /// The last automatic attempt, successful or not.
    pub attempted_at: Option<u64>,
    /// Where the next check starts in the list of repositories.
    pub cursor: usize,
    pub updates: Vec<ModelUpdate>,
    /// Remote checksums the person ignored, per model id.
    pub ignored: BTreeMap<String, Vec<String>>,
}

/// An installed model and its files, as paths inside the models folder.
#[derive(Debug, Clone)]
pub struct ModelRef {
    pub id: String,
    pub files: Vec<String>,
}

/// What Hugging Face lists for a repository now.
#[derive(Debug, Clone)]
pub struct RemoteRepo {
    pub files: Vec<RepoFile>,
    pub last_modified: Option<String>,
}

impl UpdateCache {
    /// Whether an automatic check is due.
    pub fn is_due(&self, now: u64) -> bool {
        let old = self
            .checked_at
            .is_none_or(|at| now.saturating_sub(at) >= CHECK_EVERY_MS);
        let waited = self
            .attempted_at
            .is_none_or(|at| now.saturating_sub(at) >= RETRY_AFTER_MS);
        old && waited
    }
}

/// The model's name for messages: its first file without the extension.
pub fn display_name(model_id: &str) -> &str {
    let file = model_id.rsplit('/').next().unwrap_or(model_id);
    file.strip_suffix(".gguf").unwrap_or(file)
}

/// The repositories worth asking about: those every file of some model
/// came from.
pub fn repos_to_check(models: &[ModelRef], origins: &BTreeMap<String, Origin>) -> BTreeSet<String> {
    models
        .iter()
        .filter_map(|m| single_repo(m, origins))
        .collect()
}

/// The repository all of a model's files came from, if they all have an
/// origin and it is the same one.
fn single_repo(model: &ModelRef, origins: &BTreeMap<String, Origin>) -> Option<String> {
    let mut repo: Option<&str> = None;
    for file in &model.files {
        let origin = origins.get(file)?;
        match repo {
            Some(r) if r != origin.repo => return None,
            _ => repo = Some(&origin.repo),
        }
    }
    repo.map(str::to_owned)
}

/// Models with a file whose checksum has changed upstream.
pub fn compute(
    models: &[ModelRef],
    origins: &BTreeMap<String, Origin>,
    remote: &BTreeMap<String, RemoteRepo>,
) -> Vec<ModelUpdate> {
    let mut updates = Vec::new();
    for model in models {
        let Some(repo) = single_repo(model, origins) else {
            continue;
        };
        let Some(remote) = remote.get(&repo) else {
            continue;
        };
        let mut changed = Vec::new();
        let mut comparable = true;
        for file in &model.files {
            let Some(origin) = origins.get(file) else {
                comparable = false;
                break;
            };
            // A file the repository no longer has (renamed, say) cannot be
            // compared, so the model is left alone.
            let Some(now) = remote.files.iter().find(|f| f.path == origin.path) else {
                comparable = false;
                break;
            };
            if now.sha256 != origin.sha256 {
                changed.push(now.clone());
            }
        }
        if comparable && !changed.is_empty() {
            updates.push(ModelUpdate {
                model_id: model.id.clone(),
                repo,
                total_size: changed.iter().map(|f| f.size).sum(),
                files: changed,
                last_modified: remote.last_modified.clone(),
            });
        }
    }
    updates
}

/// The cached updates that still matter: for a model still installed, not
/// ignored at this version, and not already applied.
pub fn visible(
    cache: &UpdateCache,
    models: &[ModelRef],
    origins: &BTreeMap<String, Origin>,
) -> ModelUpdates {
    let updates = cache
        .updates
        .iter()
        .filter(|u| models.iter().any(|m| m.id == u.model_id))
        .filter(|u| {
            let ignored = cache.ignored.get(&u.model_id);
            !u.files
                .iter()
                .all(|f| ignored.is_some_and(|list| list.contains(&f.sha256)))
        })
        .filter(|u| {
            // Applied since the check: the origin now has the new checksum.
            u.files.iter().any(|f| {
                origins
                    .get(&format!("{}/{}", u.repo, f.path))
                    .is_some_and(|o| o.sha256 != f.sha256)
            })
        })
        .cloned()
        .collect();
    ModelUpdates {
        checked_at: cache.checked_at,
        updates,
    }
}

/// Remembers the update's checksums as ignored and drops it from the list.
/// A newer version has other checksums, so it is reported again.
pub fn ignore(cache: &mut UpdateCache, model_id: &str) -> bool {
    let Some(at) = cache.updates.iter().position(|u| u.model_id == model_id) else {
        return false;
    };
    let update = cache.updates.remove(at);
    let list = cache.ignored.entry(model_id.to_owned()).or_default();
    for file in update.files {
        if !list.contains(&file.sha256) {
            list.push(file.sha256);
        }
    }
    true
}

/// What one round of asking Hugging Face covered.
pub struct Fetched {
    pub remote: BTreeMap<String, RemoteRepo>,
    /// Repositories this round dealt with, including ones that are gone.
    pub covered: BTreeSet<String>,
    /// Where the next round starts, so a big library is covered over time.
    pub next_cursor: usize,
}

/// Asks Hugging Face about up to `MAX_REPOS` repositories, starting at
/// `cursor` and wrapping round. A repository that is gone, private or gated
/// is skipped; any other failure (network, server error, rate limit) fails
/// the round, so a half-answered one never replaces a good result.
pub async fn fetch_remote_with<F, Fut>(
    repos: &BTreeSet<String>,
    cursor: usize,
    fetch: F,
) -> AppResult<Fetched>
where
    F: Fn(String) -> Fut,
    Fut: std::future::Future<Output = AppResult<RemoteRepo>>,
{
    let list: Vec<&String> = repos.iter().collect();
    let start = if list.is_empty() {
        0
    } else {
        cursor % list.len()
    };
    let count = list.len().min(MAX_REPOS);
    let mut remote = BTreeMap::new();
    let mut covered = BTreeSet::new();
    for i in 0..count {
        let repo = list[(start + i) % list.len()];
        match fetch(repo.clone()).await {
            Ok(info) => {
                remote.insert(repo.clone(), info);
            }
            Err(e) if hf::is_repo_gone(&e) => {}
            Err(e) => return Err(e),
        }
        covered.insert(repo.clone());
    }
    let next_cursor = if list.len() > count { start + count } else { 0 };
    Ok(Fetched {
        remote,
        covered,
        next_cursor,
    })
}

pub async fn fetch_remote(repos: &BTreeSet<String>, cursor: usize) -> AppResult<Fetched> {
    fetch_remote_with(repos, cursor, |repo| async move {
        let info = hf::repo_files(&repo).await?;
        Ok(RemoteRepo {
            files: info.files,
            last_modified: info.about.last_modified,
        })
    })
    .await
}

/// Fresh results for the repositories that were asked, the earlier ones for
/// the rest.
pub fn merge(
    old: &[ModelUpdate],
    fresh: Vec<ModelUpdate>,
    covered: &BTreeSet<String>,
) -> Vec<ModelUpdate> {
    let mut all: Vec<ModelUpdate> = old
        .iter()
        .filter(|u| !covered.contains(&u.repo))
        .cloned()
        .collect();
    all.extend(fresh);
    all
}

#[cfg(test)]
mod tests {
    use super::*;

    fn origin(repo: &str, path: &str, sha: &str) -> Origin {
        Origin {
            repo: repo.into(),
            path: path.into(),
            sha256: sha.into(),
            size: 10,
            downloaded_at: 1,
        }
    }

    fn file(path: &str, sha: &str, size: u64) -> RepoFile {
        RepoFile {
            path: path.into(),
            size,
            sha256: sha.into(),
        }
    }

    fn remote(files: Vec<RepoFile>) -> BTreeMap<String, RemoteRepo> {
        BTreeMap::from([(
            "o/r".to_owned(),
            RemoteRepo {
                files,
                last_modified: Some("2026-12-01T00:00:00.000Z".into()),
            },
        )])
    }

    fn sharded() -> (Vec<ModelRef>, BTreeMap<String, Origin>) {
        let models = vec![ModelRef {
            id: "o/r/m-00001-of-00002.gguf".into(),
            files: vec![
                "o/r/m-00001-of-00002.gguf".into(),
                "o/r/m-00002-of-00002.gguf".into(),
            ],
        }];
        let origins = BTreeMap::from([
            (
                "o/r/m-00001-of-00002.gguf".to_owned(),
                origin("o/r", "m-00001-of-00002.gguf", "a1"),
            ),
            (
                "o/r/m-00002-of-00002.gguf".to_owned(),
                origin("o/r", "m-00002-of-00002.gguf", "b1"),
            ),
        ]);
        (models, origins)
    }

    #[test]
    fn same_checksums_mean_no_update() {
        let (models, origins) = sharded();
        let remote = remote(vec![
            file("m-00001-of-00002.gguf", "a1", 5),
            file("m-00002-of-00002.gguf", "b1", 5),
        ]);
        assert!(compute(&models, &origins, &remote).is_empty());
    }

    #[test]
    fn a_changed_shard_is_reported_with_only_the_changed_files() {
        let (models, origins) = sharded();
        let remote = remote(vec![
            file("m-00001-of-00002.gguf", "a1", 5),
            file("m-00002-of-00002.gguf", "b2", 7),
        ]);
        let updates = compute(&models, &origins, &remote);
        assert_eq!(updates.len(), 1);
        assert_eq!(updates[0].model_id, "o/r/m-00001-of-00002.gguf");
        assert_eq!(updates[0].files, [file("m-00002-of-00002.gguf", "b2", 7)]);
        assert_eq!(updates[0].total_size, 7);
        assert_eq!(
            updates[0].last_modified.as_deref(),
            Some("2026-12-01T00:00:00.000Z")
        );
        let json = serde_json::to_value(&updates[0]).unwrap();
        assert_eq!(json["modelId"], "o/r/m-00001-of-00002.gguf");
        assert_eq!(json["totalSize"], 7);
    }

    #[test]
    fn hand_copied_mixed_or_renamed_models_are_never_reported() {
        let (models, mut origins) = sharded();
        let changed = remote(vec![
            file("m-00001-of-00002.gguf", "x", 5),
            file("m-00002-of-00002.gguf", "y", 5),
        ]);
        // One shard has no origin.
        origins.remove("o/r/m-00002-of-00002.gguf");
        assert!(compute(&models, &origins, &changed).is_empty());
        assert!(repos_to_check(&models, &origins).is_empty());
        // The repository dropped a file.
        let (models, origins) = sharded();
        let renamed = remote(vec![file("m-00001-of-00002.gguf", "x", 5)]);
        assert!(compute(&models, &origins, &renamed).is_empty());
        // Shards from two repositories.
        let (models, mut origins) = sharded();
        origins.insert(
            "o/r/m-00002-of-00002.gguf".into(),
            origin("other/repo", "m-00002-of-00002.gguf", "b1"),
        );
        assert!(compute(&models, &origins, &changed).is_empty());
    }

    #[test]
    fn ignoring_hides_that_version_but_not_a_newer_one() {
        let (models, origins) = sharded();
        let first = compute(
            &models,
            &origins,
            &remote(vec![
                file("m-00001-of-00002.gguf", "a2", 5),
                file("m-00002-of-00002.gguf", "b1", 5),
            ]),
        );
        let mut cache = UpdateCache {
            checked_at: Some(5),
            updates: first,
            ..Default::default()
        };
        assert_eq!(visible(&cache, &models, &origins).updates.len(), 1);
        assert!(ignore(&mut cache, "o/r/m-00001-of-00002.gguf"));
        assert!(!ignore(&mut cache, "o/r/m-00001-of-00002.gguf"));
        assert!(visible(&cache, &models, &origins).updates.is_empty());
        // The same version shows up again in the next check: still hidden.
        cache.updates = compute(
            &models,
            &origins,
            &remote(vec![
                file("m-00001-of-00002.gguf", "a2", 5),
                file("m-00002-of-00002.gguf", "b1", 5),
            ]),
        );
        assert!(visible(&cache, &models, &origins).updates.is_empty());
        // A newer version is reported.
        cache.updates = compute(
            &models,
            &origins,
            &remote(vec![
                file("m-00001-of-00002.gguf", "a3", 5),
                file("m-00002-of-00002.gguf", "b1", 5),
            ]),
        );
        let shown = visible(&cache, &models, &origins);
        assert_eq!(shown.updates.len(), 1);
        assert_eq!(shown.checked_at, Some(5));
    }

    #[test]
    fn applied_or_removed_models_drop_out() {
        let (models, mut origins) = sharded();
        let cache = UpdateCache {
            updates: compute(
                &models,
                &origins,
                &remote(vec![
                    file("m-00001-of-00002.gguf", "a2", 5),
                    file("m-00002-of-00002.gguf", "b1", 5),
                ]),
            ),
            ..Default::default()
        };
        assert!(visible(&cache, &[], &origins).updates.is_empty());
        // After the update downloads, the origin carries the new checksum.
        origins.insert(
            "o/r/m-00001-of-00002.gguf".into(),
            origin("o/r", "m-00001-of-00002.gguf", "a2"),
        );
        assert!(visible(&cache, &models, &origins).updates.is_empty());
    }

    #[test]
    fn checks_are_due_daily_with_a_pause_after_a_failure() {
        let hour = 60 * 60 * 1000;
        let mut cache = UpdateCache::default();
        assert!(cache.is_due(1));
        cache.checked_at = Some(100);
        assert!(!cache.is_due(100 + 23 * hour));
        assert!(cache.is_due(100 + 25 * hour));
        cache.attempted_at = Some(100 + 25 * hour - 1);
        assert!(!cache.is_due(100 + 25 * hour));
        assert!(cache.is_due(100 + 27 * hour));
    }

    #[test]
    fn names_a_model_by_its_first_file() {
        assert_eq!(display_name("o/r/Qwen3-8B-Q6_K.gguf"), "Qwen3-8B-Q6_K");
        assert_eq!(display_name("x.gguf"), "x");
    }

    fn ok_repo() -> RemoteRepo {
        RemoteRepo {
            files: Vec::new(),
            last_modified: None,
        }
    }

    fn repos(n: usize) -> BTreeSet<String> {
        (0..n).map(|i| format!("o/r{i:03}")).collect()
    }

    #[test]
    fn a_gone_repository_is_skipped_but_other_failures_fail_the_round() {
        let set = repos(3);
        let gone = tauri::async_runtime::block_on(fetch_remote_with(&set, 0, |repo| async move {
            if repo == "o/r001" {
                Err(crate::error::AppError::Network(hf::REPO_GONE.into()))
            } else {
                Ok(ok_repo())
            }
        }))
        .unwrap();
        assert_eq!(gone.remote.len(), 2);
        assert_eq!(gone.covered.len(), 3);
        let down = tauri::async_runtime::block_on(fetch_remote_with(&set, 0, |repo| async move {
            if repo == "o/r001" {
                Err(crate::error::AppError::Network("rate limited".into()))
            } else {
                Ok(ok_repo())
            }
        }));
        assert!(down.is_err());
    }

    #[test]
    fn a_large_library_is_covered_over_several_rounds() {
        let set = repos(MAX_REPOS + 10);
        let first =
            tauri::async_runtime::block_on(fetch_remote_with(&set, 0, |_| async { Ok(ok_repo()) }))
                .unwrap();
        assert_eq!(first.covered.len(), MAX_REPOS);
        assert!(!first.covered.contains("o/r069"));
        assert_eq!(first.next_cursor, MAX_REPOS);
        let second =
            tauri::async_runtime::block_on(fetch_remote_with(&set, first.next_cursor, |_| async {
                Ok(ok_repo())
            }))
            .unwrap();
        assert!(second.covered.contains("o/r069"));
        assert!(second.covered.contains("o/r000"));
        assert!(!first.covered.is_disjoint(&second.covered));
        let all: BTreeSet<_> = first.covered.union(&second.covered).collect();
        assert_eq!(all.len(), set.len());
    }

    #[test]
    fn merging_keeps_updates_of_repositories_not_asked() {
        let update = |repo: &str| ModelUpdate {
            model_id: format!("{repo}/m.gguf"),
            repo: repo.into(),
            files: Vec::new(),
            total_size: 0,
            last_modified: None,
        };
        let covered = BTreeSet::from(["a/x".to_owned()]);
        let merged = merge(
            &[update("a/x"), update("b/y")],
            vec![update("a/x")],
            &covered,
        );
        let repos: Vec<&str> = merged.iter().map(|u| u.repo.as_str()).collect();
        assert_eq!(repos, ["b/y", "a/x"]);
        let none = merge(&[update("a/x")], Vec::new(), &covered);
        assert!(none.is_empty());
    }
}
