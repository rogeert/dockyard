use super::gguf::{self, GgufInfo};
use crate::error::{AppError, AppResult};
use crate::paths::ModelsDir;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

/// How deep to look below the models folder. Deep enough for
/// `publisher/repo/file.gguf`, shallow enough to stay quick on a big drive.
const MAX_DEPTH: usize = 6;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelFile {
    /// Relative to the models folder, with `/` separators on every platform.
    pub path: String,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalModel {
    /// The path of the first file; stable while the files stay put.
    pub id: String,
    /// The file name without shard suffix and extension.
    pub stem: String,
    /// The folder it sits in, relative to the models folder; empty at the top.
    pub folder: String,
    pub files: Vec<ModelFile>,
    pub size: u64,
    /// Newest modification time of its files, in seconds since 1970.
    pub modified: u64,
    /// Number of parts the file names promise, when the model is split.
    pub shard_total: Option<u32>,
    /// False when a split model is missing parts.
    pub complete: bool,
    pub gguf: Option<GgufInfo>,
    /// Why the header could not be read, in plain words.
    pub header_error: Option<String>,
    /// When the server last had this model loaded, in milliseconds since
    /// 1970. Filled in by the caller from the usage record; the scan itself
    /// only reads the folder.
    pub last_used: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PartialFile {
    pub path: String,
    pub size: u64,
    pub modified: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub root: String,
    pub models: Vec<LocalModel>,
    pub partials: Vec<PartialFile>,
}

/// `name-00001-of-00003.gguf` gives `("name", 1, 3)`.
pub fn parse_shard(file_name: &str) -> Option<(&str, u32, u32)> {
    let base = strip_suffix_ci(file_name, ".gguf")?;
    let (rest, total) = base.rsplit_once("-of-")?;
    let (stem, index) = rest.rsplit_once('-')?;
    if index.len() != 5 || total.len() != 5 || stem.is_empty() {
        return None;
    }
    let index: u32 = index.parse().ok()?;
    let total: u32 = total.parse().ok()?;
    (index >= 1 && total >= 2 && index <= total).then_some((stem, index, total))
}

fn strip_suffix_ci<'a>(name: &'a str, suffix: &str) -> Option<&'a str> {
    let split = name.len().checked_sub(suffix.len())?;
    let (head, tail) = (name.get(..split)?, name.get(split..)?);
    tail.eq_ignore_ascii_case(suffix).then_some(head)
}

/// Folder, stem and promised part count: the files of one model share all three.
type GroupKey = (String, String, Option<u32>);

struct Found {
    rel: String,
    folder: String,
    name: String,
    size: u64,
    modified: u64,
}

pub fn scan(models: &ModelsDir) -> AppResult<ScanResult> {
    let root = models.root();
    let mut ggufs = Vec::new();
    let mut partials = Vec::new();
    walk(root, root, 0, &mut ggufs, &mut partials).map_err(|e| {
        AppError::ModelsFolder(format!(
            "The models folder {} cannot be read: {e}.",
            root.display()
        ))
    })?;

    // Group split files by folder, stem and promised part count.
    let mut groups: BTreeMap<GroupKey, Vec<(u32, Found)>> = BTreeMap::new();
    for f in ggufs {
        let (stem, index, total) = match parse_shard(&f.name) {
            Some((stem, index, total)) => (stem.to_owned(), index, Some(total)),
            None => (
                strip_suffix_ci(&f.name, ".gguf")
                    .unwrap_or(&f.name)
                    .to_owned(),
                1,
                None,
            ),
        };
        groups
            .entry((f.folder.clone(), stem, total))
            .or_default()
            .push((index, f));
    }

    let mut result: Vec<LocalModel> = groups
        .into_iter()
        .map(|((folder, stem, total), mut parts)| {
            parts.sort_by_key(|(index, _)| *index);
            let complete = match total {
                Some(total) => {
                    parts.len() == total as usize
                        && parts
                            .iter()
                            .enumerate()
                            .all(|(i, (index, _))| *index == i as u32 + 1)
                }
                None => true,
            };
            let first = &parts[0].1;
            let (gguf, header_error) = if parts[0].0 == 1 {
                match gguf::read_info(&root.join(&first.rel)) {
                    Ok(info) => (Some(info), None),
                    Err(e) => (
                        None,
                        Some(format!("The file header could not be read: {e}.")),
                    ),
                }
            } else {
                (
                    None,
                    Some("The first part is missing, so its details are unknown.".to_owned()),
                )
            };
            LocalModel {
                id: first.rel.clone(),
                stem,
                folder,
                size: parts.iter().map(|(_, f)| f.size).sum(),
                modified: parts.iter().map(|(_, f)| f.modified).max().unwrap_or(0),
                files: parts
                    .iter()
                    .map(|(_, f)| ModelFile {
                        path: f.rel.clone(),
                        size: f.size,
                    })
                    .collect(),
                shard_total: total,
                complete,
                gguf,
                header_error,
                last_used: None,
            }
        })
        .collect();
    result.sort_by_key(|a| a.stem.to_lowercase());

    Ok(ScanResult {
        root: crate::paths::display_path(root.to_path_buf())
            .to_string_lossy()
            .into_owned(),
        models: result,
        partials: partials
            .into_iter()
            .map(|f| PartialFile {
                path: f.rel,
                size: f.size,
                modified: f.modified,
            })
            .collect(),
    })
}

fn walk(
    root: &Path,
    dir: &Path,
    depth: usize,
    ggufs: &mut Vec<Found>,
    partials: &mut Vec<Found>,
) -> std::io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let Ok(entry) = entry else { continue };
        // A name that is not valid Unicode cannot be shown or deleted
        // reliably through the webview, so it is left alone.
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        // file_type() does not follow symlinks: links are skipped entirely,
        // so nothing outside the folder is ever listed or deleted.
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        let path = entry.path();
        if kind.is_dir() {
            if depth < MAX_DEPTH {
                // An unreadable subfolder should not hide everything else.
                let _ = walk(root, &path, depth + 1, ggufs, partials);
            }
            continue;
        }
        if !kind.is_file() {
            continue;
        }
        let is_gguf = strip_suffix_ci(&name, ".gguf").is_some();
        let is_partial = strip_suffix_ci(&name, ".gguf.part").is_some();
        if !is_gguf && !is_partial {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        let Ok(rel) = path.strip_prefix(root) else {
            continue;
        };
        let rel = rel
            .components()
            .map(|c| c.as_os_str().to_string_lossy())
            .collect::<Vec<_>>()
            .join("/");
        let folder = rel
            .rsplit_once('/')
            .map(|(f, _)| f.to_owned())
            .unwrap_or_default();
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_secs());
        let found = Found {
            rel,
            folder,
            name,
            size: meta.len(),
            modified,
        };
        if is_gguf {
            ggufs.push(found);
        } else {
            partials.push(found);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::gguf::tests::Builder;
    use tempfile::tempdir;

    #[test]
    fn parses_shard_names() {
        assert_eq!(parse_shard("Q-00002-of-00003.gguf"), Some(("Q", 2, 3)));
        assert_eq!(parse_shard("a-b-00001-of-00002.GGUF"), Some(("a-b", 1, 2)));
        assert_eq!(parse_shard("single.gguf"), None);
        assert_eq!(parse_shard("x-00004-of-00003.gguf"), None);
        assert_eq!(parse_shard("x-1-of-3.gguf"), None);
    }

    #[test]
    fn groups_shards_reads_headers_and_lists_partials() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("unsloth/qwen")).unwrap();
        let header = Builder::new()
            .string("general.architecture", "qwen3")
            .u32("qwen3.context_length", 32_768)
            .build();
        fs::write(root.join("unsloth/qwen/Q-00001-of-00002.gguf"), &header).unwrap();
        fs::write(
            root.join("unsloth/qwen/Q-00002-of-00002.gguf"),
            vec![0u8; 100],
        )
        .unwrap();
        fs::write(root.join("small.gguf"), b"not a gguf").unwrap();
        fs::write(root.join("big.gguf.part"), vec![0u8; 10]).unwrap();
        fs::write(root.join("notes.txt"), b"ignored").unwrap();
        fs::create_dir(root.join(".hidden")).unwrap();
        fs::write(root.join(".hidden/x.gguf"), b"ignored").unwrap();

        let result = scan(&ModelsDir::existing(root).unwrap()).unwrap();
        assert_eq!(result.models.len(), 2);

        let qwen = result.models.iter().find(|m| m.stem == "Q").unwrap();
        assert_eq!(qwen.id, "unsloth/qwen/Q-00001-of-00002.gguf");
        assert_eq!(qwen.folder, "unsloth/qwen");
        assert_eq!(qwen.files.len(), 2);
        assert_eq!(qwen.size, header.len() as u64 + 100);
        assert!(qwen.complete);
        assert_eq!(qwen.gguf.as_ref().unwrap().context_length, Some(32_768));

        let small = result.models.iter().find(|m| m.stem == "small").unwrap();
        assert!(small.gguf.is_none());
        assert!(small.header_error.is_some());

        assert_eq!(result.partials.len(), 1);
        assert_eq!(result.partials[0].path, "big.gguf.part");
    }

    #[test]
    fn marks_split_models_with_missing_parts() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join("M-00002-of-00003.gguf"), b"x").unwrap();
        let result = scan(&ModelsDir::existing(dir.path()).unwrap()).unwrap();
        let m = &result.models[0];
        assert!(!m.complete);
        assert_eq!(m.shard_total, Some(3));
        assert!(m.header_error.is_some());
    }

    #[cfg(unix)]
    #[test]
    fn skips_symlinks() {
        let dir = tempdir().unwrap();
        let elsewhere = tempdir().unwrap();
        fs::write(elsewhere.path().join("x.gguf"), b"x").unwrap();
        std::os::unix::fs::symlink(elsewhere.path(), dir.path().join("link")).unwrap();
        std::os::unix::fs::symlink(elsewhere.path().join("x.gguf"), dir.path().join("y.gguf"))
            .unwrap();
        let result = scan(&ModelsDir::existing(dir.path()).unwrap()).unwrap();
        assert!(result.models.is_empty());
    }
}
