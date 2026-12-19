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
    /// When the repository was created, as Hugging Face writes it (ISO 8601).
    pub created_at: Option<String>,
    /// From the `license:` tag, such as "apache-2.0".
    pub licence: Option<String>,
}

#[derive(Deserialize)]
struct RawHit {
    id: String,
    #[serde(default)]
    downloads: u64,
    #[serde(default)]
    likes: u64,
    pipeline_tag: Option<String>,
    #[serde(rename = "createdAt")]
    created_at: Option<String>,
    #[serde(default)]
    tags: Vec<String>,
}

/// How search results are ordered.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SearchSort {
    #[default]
    Downloads,
    Newest,
    Likes,
}

fn licence_tag(tags: &[String]) -> Option<String> {
    tags.iter()
        .find_map(|tag| tag.strip_prefix("license:"))
        .filter(|l| !l.is_empty() && l.len() <= 64)
        .map(str::to_owned)
}

/// A short, plain string from Hugging Face, or nothing.
fn short(value: Option<String>, max: usize) -> Option<String> {
    value.filter(|v| !v.is_empty() && v.len() <= max && !v.chars().any(char::is_control))
}

pub async fn search(query: &str, sort: SearchSort) -> AppResult<Vec<SearchHit>> {
    let query = query.trim();
    if query.is_empty() || query.len() > 200 {
        return Ok(Vec::new());
    }
    let sort = match sort {
        SearchSort::Downloads => "downloads",
        SearchSort::Newest => "createdAt",
        SearchSort::Likes => "likes",
    };
    let hits: Vec<RawHit> = client()
        .get(API)
        .query(&[
            ("search", query),
            ("filter", "gguf"),
            ("sort", sort),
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
            licence: licence_tag(&hit.tags),
            repo: hit.id,
            downloads: hit.downloads,
            likes: hit.likes,
            pipeline: short(hit.pipeline_tag, 64),
            created_at: short(hit.created_at, 40),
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
    /// The commit the listing describes. Downloads fetch from this exact
    /// revision, so the checksums always match even if files change upstream.
    pub revision: String,
    pub gated: bool,
    pub files: Vec<RepoFile>,
    /// What Hugging Face says about the model, for Discover.
    pub about: RepoAbout,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoAbout {
    pub downloads: u64,
    pub likes: u64,
    pub last_modified: Option<String>,
    pub licence: Option<String>,
    pub pipeline: Option<String>,
    /// Parameters, from the GGUF header Hugging Face reads.
    pub parameters: Option<u64>,
    pub architecture: Option<String>,
    pub context_length: Option<u64>,
    /// Whether the repository has a vision projector (an `mmproj` file).
    pub has_projector: bool,
}

#[derive(Deserialize)]
struct RawInfo {
    #[serde(default)]
    gated: serde_json::Value,
    sha: Option<String>,
    #[serde(default)]
    downloads: u64,
    #[serde(default)]
    likes: u64,
    #[serde(rename = "lastModified")]
    last_modified: Option<String>,
    pipeline_tag: Option<String>,
    #[serde(rename = "cardData", default)]
    card: serde_json::Value,
    #[serde(default)]
    gguf: serde_json::Value,
    #[serde(default)]
    tags: Vec<String>,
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
    let info: RawInfo = get_json(&format!("{API}/{repo}"), &[]).await?.0;
    let revision = info
        .sha
        .filter(|sha| sha.len() == 40 && sha.chars().all(|c| c.is_ascii_hexdigit()))
        .ok_or_else(|| {
            AppError::Network("Hugging Face did not say which revision to download.".into())
        })?;
    // The listing comes in pages; follow them, within reason.
    let mut entries: Vec<RawEntry> = Vec::new();
    let mut url = format!("{API}/{repo}/tree/{revision}");
    let mut query: &[(&str, &str)] = &[("recursive", "true")];
    for _ in 0..MAX_PAGES {
        let (page, next): (Vec<RawEntry>, Option<String>) = get_json(&url, query).await?;
        entries.extend(page);
        match next {
            Some(next) if next.starts_with("https://huggingface.co/") => {
                url = next;
                query = &[];
            }
            _ => break,
        }
    }
    let has_projector = entries.iter().any(|e| {
        e.kind == "file" && {
            let name = e.path.to_lowercase();
            name.contains("mmproj") && name.ends_with(".gguf")
        }
    });
    let about = RepoAbout {
        downloads: info.downloads,
        likes: info.likes,
        last_modified: short(info.last_modified, 40),
        licence: short(
            info.card
                .get("license")
                .and_then(|l| l.as_str())
                .map(str::to_owned),
            64,
        )
        .or_else(|| licence_tag(&info.tags)),
        pipeline: short(info.pipeline_tag, 64),
        parameters: info.gguf.get("total").and_then(serde_json::Value::as_u64),
        architecture: short(
            info.gguf
                .get("architecture")
                .and_then(|a| a.as_str())
                .map(str::to_owned),
            64,
        ),
        context_length: info
            .gguf
            .get("context_length")
            .and_then(serde_json::Value::as_u64),
        has_projector,
    };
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
        revision,
        // The API says false, "auto" or "manual".
        gated: !matches!(
            info.gated,
            serde_json::Value::Bool(false) | serde_json::Value::Null
        ),
        files,
        about,
    })
}

/// A benchmark result someone published on Hugging Face for a model.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReportedScore {
    /// The benchmark's dataset, such as "Idavidrein/gpqa".
    pub benchmark: String,
    pub task: Option<String>,
    pub value: f64,
    /// Whether Hugging Face verified the result; most are not.
    pub verified: bool,
    pub source: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModelScores {
    /// The original model the GGUF repository was made from, whose scores
    /// these are; the repository itself when it has none.
    pub model: String,
    pub scores: Vec<ReportedScore>,
}

/// Reported benchmark scores for a GGUF repository, read from the model it
/// was quantised from (GGUF repositories carry none of their own).
pub async fn model_scores(repo: &str) -> AppResult<ModelScores> {
    if !valid_repo(repo) {
        return Err(AppError::InvalidInput(format!(
            "{repo} is not a repository name."
        )));
    }
    let info: serde_json::Value = get_json(&format!("{API}/{repo}"), &[("expand[]", "baseModels")])
        .await?
        .0;
    let base = info
        .get("baseModels")
        .and_then(|b| b.get("models"))
        .and_then(serde_json::Value::as_array)
        .and_then(|models| models.first())
        .and_then(|m| m.get("id"))
        .and_then(serde_json::Value::as_str)
        .filter(|id| valid_repo(id))
        .unwrap_or(repo)
        .to_owned();
    let body: serde_json::Value =
        get_json(&format!("{API}/{base}"), &[("expand[]", "evalResults")])
            .await?
            .0;
    Ok(ModelScores {
        scores: parse_scores(&body),
        model: base,
    })
}

fn parse_scores(body: &serde_json::Value) -> Vec<ReportedScore> {
    let Some(list) = body
        .get("evalResults")
        .and_then(serde_json::Value::as_array)
    else {
        return Vec::new();
    };
    list.iter()
        .take(200)
        .filter_map(|entry| {
            let data = entry.get("data")?;
            let dataset = data.get("dataset")?;
            let benchmark = short(
                dataset
                    .get("id")
                    .and_then(|v| v.as_str())
                    .map(str::to_owned),
                120,
            )?;
            let value = data.get("value")?.as_f64().filter(|v| v.is_finite())?;
            Some(ReportedScore {
                benchmark,
                task: short(
                    dataset
                        .get("task_id")
                        .and_then(|v| v.as_str())
                        .map(str::to_owned),
                    80,
                ),
                value,
                verified: entry
                    .get("verified")
                    .and_then(serde_json::Value::as_bool)
                    .unwrap_or(false),
                source: short(
                    data.get("source")
                        .and_then(|s| s.get("name"))
                        .and_then(|v| v.as_str())
                        .map(str::to_owned),
                    160,
                ),
            })
        })
        .collect()
}

const MAX_PAGES: usize = 20;
/// Larger answers than this are not a model listing.
const MAX_BODY: usize = 20 * 1024 * 1024;

/// Fetches JSON with a size limit, returning the `Link: rel="next"` page too.
async fn get_json<T: serde::de::DeserializeOwned>(
    url: &str,
    query: &[(&str, &str)],
) -> AppResult<(T, Option<String>)> {
    let response = client()
        .get(url)
        .query(query)
        .send()
        .await
        .map_err(network)?
        .error_for_status()
        .map_err(not_found)?;
    let next = response
        .headers()
        .get(reqwest::header::LINK)
        .and_then(|v| v.to_str().ok())
        .and_then(next_link);
    if response
        .content_length()
        .is_some_and(|n| n > MAX_BODY as u64)
    {
        return Err(AppError::Network(
            "Hugging Face sent an unexpectedly large answer.".into(),
        ));
    }
    let bytes = response.bytes().await.map_err(network)?;
    if bytes.len() > MAX_BODY {
        return Err(AppError::Network(
            "Hugging Face sent an unexpectedly large answer.".into(),
        ));
    }
    let value = serde_json::from_slice(&bytes)
        .map_err(|e| AppError::Network(format!("Hugging Face sent something unexpected: {e}.")))?;
    Ok((value, next))
}

/// The `rel="next"` URL of a `Link` header.
fn next_link(header: &str) -> Option<String> {
    header.split(',').find_map(|part| {
        let (url, params) = part.split_once(';')?;
        params.contains("rel=\"next\"").then(|| {
            url.trim()
                .trim_start_matches('<')
                .trim_end_matches('>')
                .to_owned()
        })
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
    fn reads_reported_scores_and_skips_broken_ones() {
        let body = serde_json::json!({"evalResults": [
            {"verified": false, "data": {"dataset": {"id": "a/gpqa", "task_id": "diamond"}, "value": 62.5, "source": {"name": "Authors"}}},
            {"data": {"dataset": {"id": "b/x"}, "value": "high"}},
            {"data": {"value": 3.0}}
        ]});
        let scores = parse_scores(&body);
        assert_eq!(scores.len(), 1);
        assert_eq!(scores[0].benchmark, "a/gpqa");
        assert_eq!(scores[0].task.as_deref(), Some("diamond"));
        assert_eq!(scores[0].value, 62.5);
        assert_eq!(scores[0].source.as_deref(), Some("Authors"));
        assert!(parse_scores(&serde_json::json!({})).is_empty());
    }

    #[test]
    fn reads_the_next_page_link() {
        assert_eq!(
            next_link(r#"<https://huggingface.co/api/models/a/b/tree/x?cursor=abc>; rel="next""#)
                .as_deref(),
            Some("https://huggingface.co/api/models/a/b/tree/x?cursor=abc")
        );
        assert_eq!(next_link(r#"<https://x>; rel="prev""#), None);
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
            let hits = super::search("qwen3 0.6b", super::SearchSort::Downloads)
                .await
                .unwrap();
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
