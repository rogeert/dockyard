//! Saved Playground chats: one JSON file per chat in `<app data>/chats/`.
//! The turns are opaque here; the webview owns their shape. Ids are checked
//! against a strict pattern so no path ever comes from the webview.

use crate::error::{AppError, AppResult};
use crate::store::{now_ms, write_atomic};
use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::Manager;

const MAX_BYTES: usize = 5 * 1024 * 1024;
const DEFAULT_TITLE: &str = "New chat";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chat {
    pub id: String,
    pub title: String,
    pub model: Option<String>,
    #[serde(default)]
    pub created_at: u64,
    #[serde(default)]
    pub updated_at: u64,
    pub turns: serde_json::Value,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSummary {
    pub id: String,
    pub title: String,
    pub model: Option<String>,
    pub created_at: u64,
    pub updated_at: u64,
    pub turn_count: usize,
}

/// Header fields only; `turns` is parsed for its length alone.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Header {
    id: String,
    title: String,
    model: Option<String>,
    created_at: u64,
    updated_at: u64,
    turns: Vec<IgnoredAny>,
}

impl From<Header> for ChatSummary {
    fn from(h: Header) -> Self {
        ChatSummary {
            id: h.id,
            title: h.title,
            model: h.model,
            created_at: h.created_at,
            updated_at: h.updated_at,
            turn_count: h.turns.len(),
        }
    }
}

fn summary_of(chat: &Chat) -> ChatSummary {
    ChatSummary {
        id: chat.id.clone(),
        title: chat.title.clone(),
        model: chat.model.clone(),
        created_at: chat.created_at,
        updated_at: chat.updated_at,
        turn_count: chat.turns.as_array().map_or(0, Vec::len),
    }
}

fn bad(msg: &str) -> AppError {
    AppError::InvalidInput(msg.to_owned())
}

fn io(e: std::io::Error) -> AppError {
    AppError::Io(format!("Could not use the saved chats: {e}"))
}

fn valid_id(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn file_for(dir: &Path, id: &str) -> AppResult<PathBuf> {
    if !valid_id(id) {
        return Err(bad("That chat id is not valid."));
    }
    Ok(dir.join(format!("{id}.json")))
}

fn clean_title(title: &str) -> AppResult<String> {
    let t = title.trim();
    if t.chars().any(char::is_control) {
        return Err(bad("A chat title cannot contain control characters."));
    }
    if t.is_empty() {
        return Ok(DEFAULT_TITLE.to_owned());
    }
    if t.chars().count() > 200 {
        return Err(bad("A chat title can be at most 200 characters."));
    }
    Ok(t.to_owned())
}

fn read_chat(file: &Path) -> AppResult<Chat> {
    let bytes = std::fs::read(file).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => AppError::Io("That chat no longer exists.".into()),
        _ => io(e),
    })?;
    serde_json::from_slice(&bytes)
        .map_err(|_| AppError::Io("That chat file is damaged and cannot be opened.".into()))
}

pub fn list(dir: &Path) -> Vec<ChatSummary> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut out: Vec<ChatSummary> = entries
        .flatten()
        .filter_map(|e| {
            let path = e.path();
            if path.extension().is_none_or(|x| x != "json") || !path.is_file() {
                return None;
            }
            let header = std::fs::read(&path)
                .map_err(|e| e.to_string())
                .and_then(|b| serde_json::from_slice::<Header>(&b).map_err(|e| e.to_string()));
            // The file name is the id get_chat and delete_chat look up, so it
            // wins over an id field that was edited by hand.
            let stem = path.file_stem().and_then(|s| s.to_str()).map(str::to_owned);
            match (header, stem) {
                (Ok(h), Some(stem)) if valid_id(&stem) => {
                    let mut summary: ChatSummary = h.into();
                    summary.id = stem;
                    Some(summary)
                }
                (Ok(_), _) => None,
                (Err(err), _) => {
                    eprintln!("chats: skipping {}: {err}", path.display());
                    None
                }
            }
        })
        .collect();
    out.sort_by(|a, b| {
        b.updated_at
            .cmp(&a.updated_at)
            .then_with(|| a.id.cmp(&b.id))
    });
    out
}

pub fn get(dir: &Path, id: &str) -> AppResult<Chat> {
    read_chat(&file_for(dir, id)?)
}

pub fn save(dir: &Path, mut chat: Chat) -> AppResult<ChatSummary> {
    let file = file_for(dir, &chat.id)?;
    chat.title = clean_title(&chat.title)?;
    if !chat.turns.is_array() {
        return Err(bad("The chat turns must be a list."));
    }
    let size = serde_json::to_vec(&chat)
        .map_err(|_| bad("The chat could not be saved."))?
        .len();
    if size > MAX_BYTES {
        return Err(bad("This chat is too large to save (over 5 MB)."));
    }
    let now = now_ms();
    chat.created_at = std::fs::read(&file)
        .ok()
        .and_then(|b| serde_json::from_slice::<Chat>(&b).ok())
        .map_or(now, |old| old.created_at);
    if chat.created_at == 0 {
        chat.created_at = now;
    }
    chat.updated_at = now;
    write_atomic(&file, &chat).map_err(io)?;
    Ok(summary_of(&chat))
}

pub fn rename(dir: &Path, id: &str, title: &str) -> AppResult<ChatSummary> {
    let file = file_for(dir, id)?;
    let title = clean_title(title)?;
    let mut chat = read_chat(&file)?;
    chat.title = title;
    chat.updated_at = now_ms();
    write_atomic(&file, &chat).map_err(io)?;
    Ok(summary_of(&chat))
}

pub fn delete(dir: &Path, id: &str) -> AppResult<()> {
    match std::fs::remove_file(file_for(dir, id)?) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(io(e)),
    }
}

pub fn delete_all(dir: &Path) -> AppResult<usize> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Ok(0);
    };
    let mut count = 0;
    for e in entries.flatten() {
        let path = e.path();
        if path.extension().is_some_and(|x| x == "json")
            && path.is_file()
            && std::fs::remove_file(&path).is_ok()
        {
            count += 1;
        }
    }
    Ok(count)
}

fn chats_dir(app: &tauri::AppHandle) -> AppResult<PathBuf> {
    app.path()
        .app_data_dir()
        .map(|d| d.join("chats"))
        .map_err(|_| AppError::Io("Dockyard's data folder could not be found.".into()))
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::Io("The chat task did not finish.".into()))?
}

#[tauri::command]
pub async fn list_chats(app: tauri::AppHandle) -> AppResult<Vec<ChatSummary>> {
    let dir = chats_dir(&app)?;
    blocking(move || Ok(list(&dir))).await
}

#[tauri::command]
pub async fn get_chat(app: tauri::AppHandle, id: String) -> AppResult<Chat> {
    let dir = chats_dir(&app)?;
    blocking(move || get(&dir, &id)).await
}

#[tauri::command]
pub async fn save_chat(app: tauri::AppHandle, chat: Chat) -> AppResult<ChatSummary> {
    let dir = chats_dir(&app)?;
    blocking(move || save(&dir, chat)).await
}

#[tauri::command]
pub async fn rename_chat(
    app: tauri::AppHandle,
    id: String,
    title: String,
) -> AppResult<ChatSummary> {
    let dir = chats_dir(&app)?;
    blocking(move || rename(&dir, &id, &title)).await
}

#[tauri::command]
pub async fn delete_chat(app: tauri::AppHandle, id: String) -> AppResult<()> {
    let dir = chats_dir(&app)?;
    blocking(move || delete(&dir, &id)).await
}

#[tauri::command]
pub async fn delete_all_chats(app: tauri::AppHandle) -> AppResult<usize> {
    let dir = chats_dir(&app)?;
    blocking(move || delete_all(&dir)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn chat(id: &str, title: &str) -> Chat {
        Chat {
            id: id.into(),
            title: title.into(),
            model: Some("m".into()),
            created_at: 0,
            updated_at: 0,
            turns: json!([{ "role": "user" }, { "role": "assistant" }]),
        }
    }

    #[test]
    fn round_trip_keeps_created_at() {
        let d = tempfile::tempdir().unwrap();
        let s1 = save(d.path(), chat("a-1", "  Hello  ")).unwrap();
        assert_eq!((s1.title.as_str(), s1.turn_count), ("Hello", 2));
        std::thread::sleep(std::time::Duration::from_millis(5));
        let s2 = save(d.path(), chat("a-1", "")).unwrap();
        assert_eq!(s2.title, "New chat");
        assert_eq!(s2.created_at, s1.created_at);
        assert!(s2.updated_at > s1.updated_at);
        let got = get(d.path(), "a-1").unwrap();
        assert_eq!(got.turns, chat("a-1", "").turns);
        let r = rename(d.path(), "a-1", "Renamed").unwrap();
        assert_eq!(r.title, "Renamed");
    }

    #[test]
    fn lists_newest_first_and_skips_corrupt() {
        let d = tempfile::tempdir().unwrap();
        save(d.path(), chat("one", "1")).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
        save(d.path(), chat("two", "2")).unwrap();
        std::fs::write(d.path().join("bad.json"), "{ nope").unwrap();
        let ids: Vec<_> = list(d.path()).into_iter().map(|c| c.id).collect();
        assert_eq!(ids, ["two", "one"]);
        assert!(list(&d.path().join("missing")).is_empty());
    }

    #[test]
    fn refuses_bad_ids_and_inputs() {
        let d = tempfile::tempdir().unwrap();
        for id in ["", "../x", "A", "a/b", "a.b", &"a".repeat(65)] {
            assert!(save(d.path(), chat(id, "t")).is_err(), "{id}");
            assert!(get(d.path(), id).is_err());
            assert!(delete(d.path(), id).is_err());
        }
        assert!(save(d.path(), chat("ok", "bad\ntitle")).is_err());
        let mut c = chat("ok", "t");
        c.turns = json!({});
        assert!(save(d.path(), c).is_err());
    }

    #[test]
    fn enforces_size_limit() {
        let d = tempfile::tempdir().unwrap();
        let mut c = chat("big", "t");
        c.turns = json!([{ "text": "x".repeat(MAX_BYTES) }]);
        assert!(save(d.path(), c).is_err());
    }

    #[test]
    fn delete_all_only_removes_json() {
        let d = tempfile::tempdir().unwrap();
        save(d.path(), chat("a", "a")).unwrap();
        save(d.path(), chat("b", "b")).unwrap();
        std::fs::write(d.path().join("notes.txt"), "keep").unwrap();
        delete(d.path(), "nothing").unwrap();
        assert_eq!(delete_all(d.path()).unwrap(), 2);
        assert!(d.path().join("notes.txt").exists());
    }
}
