//! Hugging Face: search, file listings with their LFS checksums, and the
//! built-in list of recommended models. Every response is untrusted input:
//! names are validated before they become paths on disk.

use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;
use std::time::Duration;

const API: &str = "https://huggingface.co/api/models";

pub fn client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .user_agent(concat!("Dockyard/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(60))
            .build()
            .expect("the HTTP client could not be built")
    })
}

fn network(e: reqwest::Error) -> AppError {
    AppError::Network(format!("Hugging Face could not be reached: {e}."))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Recommended {
    pub repo: String,
    pub name: String,
    pub summary: String,
    pub licence: String,
    pub tags: Vec<String>,
}

pub fn recommended() -> Vec<Recommended> {
    serde_json::from_str(include_str!("../../catalog/recommended.json"))
        .expect("catalog/recommended.json is valid")
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub repo: String,
    pub downloads: u64,
    pub likes: u64,
    pub pipeline: Option<String>,
}

#[derive(Deserialize)]
struct RawHit {
    id: String,
    #[serde(default)]
    downloads: u64,
    #[serde(default)]
    likes: u64,
    pipeline_tag: Option<String>,
}

pub async fn search(query: &str) -> AppResult<Vec<SearchHit>> {
    let query = query.trim();
    if query.is_empty() || query.len() > 200 {
        return Ok(Vec::new());
    }
    let hits: Vec<RawHit> = client()
        .get(API)
        .query(&[
            ("search", query),
            ("filter", "gguf"),
            ("sort", "downloads"),
            ("direction", "-1"),
            ("limit", "40"),
        ])
        .send()
        .await
        .map_err(network)?
        .error_for_status()
        .map_err(network)?
        .json()
        .await
        .map_err(network)?;
    Ok(hits
        .into_iter()
        .filter(|hit| valid_repo(&hit.id))
        .map(|hit| SearchHit {
            repo: hit.id,
            downloads: hit.downloads,
            likes: hit.likes,
            pipeline: hit.pipeline_tag,
        })
        .collect())
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoFile {
    /// Path inside the repository, with `/` separators.
    pub path: String,
    pub size: u64,
    /// SHA-256 from the repository's LFS metadata.
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoInfo {
    pub repo: String,
    pub gated: bool,
    pub files: Vec<RepoFile>,
}

#[derive(Deserialize)]
struct RawInfo {
    #[serde(default)]
    gated: serde_json::Value,
}

#[derive(Deserialize)]
struct RawEntry {
    #[serde(rename = "type")]
    kind: String,
    path: String,
    lfs: Option<RawLfs>,
}

#[derive(Deserialize)]
struct RawLfs {
    oid: String,
    size: u64,
}

/// The repository's GGUF model files, each with size and SHA-256. Files
/// without LFS metadata are left out: there would be nothing to verify.
pub async fn repo_files(repo: &str) -> AppResult<RepoInfo> {
    if !valid_repo(repo) {
        return Err(AppError::InvalidInput(format!(
            "{repo} is not a repository name."
        )));
    }
    let info: RawInfo = client()
        .get(format!("{API}/{repo}"))
        .send()
        .await
        .map_err(network)?
        .error_for_status()
        .map_err(not_found)?
        .json()
        .await
        .map_err(network)?;
    let entries: Vec<RawEntry> = client()
        .get(format!("{API}/{repo}/tree/main"))
        .query(&[("recursive", "true")])
        .send()
        .await
        .map_err(network)?
        .error_for_status()
        .map_err(not_found)?
        .json()
        .await
        .map_err(network)?;
    let files = entries
        .into_iter()
        .filter(|e| e.kind == "file")
        .filter_map(|e| {
            let lfs = e.lfs?;
            let name = e.path.rsplit('/').next().unwrap_or(&e.path).to_lowercase();
            // Vision projectors go with a model, they are not one.
            let wanted = name.ends_with(".gguf") && !name.contains("mmproj");
            (wanted && valid_file_path(&e.path) && valid_sha256(&lfs.oid)).then(|| RepoFile {
                path: e.path,
                size: lfs.size,
                sha256: lfs.oid.to_lowercase(),
            })
        })
        .collect();
    Ok(RepoInfo {
        repo: repo.to_owned(),
        // The API says false, "auto" or "manual".
        gated: !matches!(
            info.gated,
            serde_json::Value::Bool(false) | serde_json::Value::Null
        ),
        files,
    })
}

fn not_found(e: reqwest::Error) -> AppError {
    match e.status().map(|s| s.as_u16()) {
        Some(401 | 404) => {
            AppError::Network("That repository does not exist or is private.".into())
        }
        _ => network(e),
    }
}

/// `owner/name`, each part a plain Hugging Face name.
pub fn valid_repo(repo: &str) -> bool {
    let mut parts = repo.split('/');
    let ok = |p: Option<&str>| {
        p.is_some_and(|p| {
            !p.is_empty()
                && p.len() <= 96
                && p != "."
                && p != ".."
                && p.chars()
                    .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
        })
    };
    ok(parts.next()) && ok(parts.next()) && parts.next().is_none()
}

/// A path that is safe to recreate below the models folder on every OS.
pub fn valid_file_path(path: &str) -> bool {
    !path.is_empty()
        && path.len() <= 400
        && path.split('/').all(|part| {
            let stem = part.split('.').next().unwrap_or("").to_ascii_uppercase();
            let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
                || ((stem.starts_with("COM") || stem.starts_with("LPT")) && stem.len() == 4);
            !part.is_empty()
                && part != "."
                && part != ".."
                && !part.ends_with('.')
                && !part.ends_with(' ')
                && !reserved
                && part
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || "-_.+ ()[]".contains(c))
        })
}

fn valid_sha256(hex: &str) -> bool {
    hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recommended_list_parses_and_names_valid_repos() {
        let list = recommended();
        assert!(!list.is_empty());
        assert!(list.iter().all(|r| valid_repo(&r.repo)));
    }

    #[test]
    fn validates_repository_names() {
        assert!(valid_repo("Qwen/Qwen3-0.6B-GGUF"));
        assert!(!valid_repo("Qwen"));
        assert!(!valid_repo("a/b/c"));
        assert!(!valid_repo("../x"));
        assert!(!valid_repo("a/.."));
        assert!(!valid_repo("a/b?c"));
    }

    #[test]
    fn validates_file_paths() {
        assert!(valid_file_path("Qwen3-0.6B-Q8_0.gguf"));
        assert!(valid_file_path("Q4_K_M/model-00001-of-00002.gguf"));
        for bad in [
            "",
            "../x.gguf",
            "a//b.gguf",
            "CON.gguf",
            "nul",
            "x.gguf.",
            "a\\b.gguf",
            "a:b.gguf",
            "/abs.gguf",
        ] {
            assert!(!valid_file_path(bad), "{bad:?}");
        }
    }
}

#[cfg(test)]
mod live {
    /// Talks to Hugging Face; run with `cargo test -- --ignored`.
    #[test]
    #[ignore = "needs the network"]
    fn searches_and_lists_files() {
        tauri::async_runtime::block_on(async {
            let hits = super::search("qwen3 0.6b").await.unwrap();
            assert!(!hits.is_empty());
            let info = super::repo_files("Qwen/Qwen3-0.6B-GGUF").await.unwrap();
            assert!(!info.gated);
            assert!(
                info.files
                    .iter()
                    .any(|f| f.path.ends_with(".gguf") && f.sha256.len() == 64)
            );
            eprintln!("{:?}", info.files);
        });
    }
}
