//! The download queue. Files stream to `<name>.part` with the SHA-256
//! computed on the way, resume with HTTP Range, and are renamed into place
//! only after size and checksum match. A paused, cancelled or failed
//! download keeps its `.part` file and a small `.part.json` note saying where
//! it came from, so it can resume later, even after Dockyard restarts.

use super::hf::{self, RepoFile};
use super::space;
use crate::error::{AppError, AppResult};
use crate::paths::ModelsDir;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::ipc::Channel;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::Notify;

const PARALLEL: usize = 2;
const PROGRESS_EVERY: Duration = Duration::from_millis(250);
/// Room left on the disk after a download, so the system keeps breathing.
const SPARE_BYTES: u64 = 1_000_000_000;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum DownloadState {
    Queued,
    #[serde(rename_all = "camelCase")]
    Running {
        received: u64,
        bytes_per_second: u64,
    },
    #[serde(rename_all = "camelCase")]
    Paused {
        received: u64,
    },
    Verifying,
    Done,
    #[serde(rename_all = "camelCase")]
    Failed {
        message: String,
        received: u64,
    },
    #[serde(rename_all = "camelCase")]
    Cancelled {
        received: u64,
    },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadInfo {
    pub id: u64,
    pub repo: String,
    /// The repository commit the files and checksums come from.
    pub revision: String,
    /// The first file's name, which names the model and its quantisation.
    pub file: String,
    /// Where the files go, relative to the models folder.
    pub folder: String,
    pub files: Vec<RepoFile>,
    pub total: u64,
    pub state: DownloadState,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DownloadEvent {
    Snapshot { downloads: Vec<DownloadInfo> },
}

/// Written beside a `.part` file so the download can resume after a restart.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartNote {
    pub repo: String,
    /// Notes from before revisions were pinned read as `main`.
    #[serde(default = "main_revision")]
    pub revision: String,
    pub files: Vec<RepoFile>,
}

fn main_revision() -> String {
    "main".into()
}

fn valid_revision(revision: &str) -> bool {
    revision == "main" || (revision.len() == 40 && revision.chars().all(|c| c.is_ascii_hexdigit()))
}

fn is_active(state: &DownloadState) -> bool {
    matches!(
        state,
        DownloadState::Queued | DownloadState::Running { .. } | DownloadState::Verifying
    )
}

const RUN: u8 = 0;
const PAUSE: u8 = 1;
const CANCEL: u8 = 2;

struct Job {
    info: DownloadInfo,
    control: Arc<AtomicU8>,
    /// Wakes a waiting download when Pause or Cancel is pressed.
    wake: Arc<Notify>,
    /// The models folder this download writes to, fixed when it was added.
    models_dir: PathBuf,
}

struct Inner {
    jobs: Vec<Job>,
    next_id: u64,
    subscribers: Vec<(String, Channel<DownloadEvent>)>,
}

#[derive(Clone)]
pub struct DownloadManager {
    inner: Arc<Mutex<Inner>>,
    /// Where files are fetched from; a local server in tests.
    base_url: String,
}

impl Default for DownloadManager {
    fn default() -> Self {
        Self::new()
    }
}

impl DownloadManager {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(Inner {
                jobs: Vec::new(),
                next_id: 1,
                subscribers: Vec::new(),
            })),
            base_url: "https://huggingface.co".into(),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn connect(&self, window: &str, channel: Channel<DownloadEvent>) -> Vec<DownloadInfo> {
        let mut inner = self.lock();
        inner.subscribers.retain(|(label, _)| label != window);
        inner.subscribers.push((window.to_owned(), channel));
        snapshot(&inner)
    }

    /// Whether a download is writing to this path (relative, `/`-separated).
    pub fn is_busy(&self, rel: &str) -> bool {
        self.lock().jobs.iter().any(|job| {
            is_active(&job.info.state)
                && job.info.files.iter().any(|f| {
                    let path = format!("{}/{}", job.info.folder, f.path);
                    rel == path || rel == format!("{path}.part")
                })
        })
    }

    /// Whether any download is active, which keeps the models folder fixed.
    pub fn any_active(&self) -> bool {
        self.lock()
            .jobs
            .iter()
            .any(|job| is_active(&job.info.state))
    }

    /// Drops paused, failed and finished downloads from the list, for a new
    /// models folder: they belong to the old one. Their files stay there.
    pub fn forget_inactive(&self) {
        let mut inner = self.lock();
        inner.jobs.retain(|job| is_active(&job.info.state));
        broadcast(&mut inner);
    }

    /// Queues the chosen files of a repository. The sizes and checksums come
    /// from Hugging Face again here, never from the webview.
    pub async fn add(&self, models_dir: PathBuf, repo: &str, paths: &[String]) -> AppResult<u64> {
        let info = hf::repo_files(repo).await?;
        let files: Vec<RepoFile> = paths
            .iter()
            .map(|p| {
                info.files
                    .iter()
                    .find(|f| &f.path == p)
                    .cloned()
                    .ok_or_else(|| {
                        AppError::InvalidInput(format!("{p} is not a model file in {repo}."))
                    })
            })
            .collect::<AppResult<_>>()?;
        self.enqueue(models_dir, repo, &info.revision, files)
    }

    /// Queues a download again from the note beside a partial file.
    pub fn resume_partial(&self, models_dir: PathBuf, part_rel: &str) -> AppResult<u64> {
        let models = ModelsDir::existing(&models_dir)?;
        let note_path = models.resolve_entry(Path::new(&format!("{part_rel}.json")))?;
        let note: PartNote = std::fs::read(&note_path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .ok_or_else(|| {
                AppError::InvalidInput(
                    "Dockyard does not know where this partial download came from, so it can only be discarded.".into(),
                )
            })?;
        if !hf::valid_repo(&note.repo)
            || !valid_revision(&note.revision)
            || note.files.iter().any(|f| !hf::valid_file_path(&f.path))
        {
            return Err(AppError::InvalidInput(
                "The download note is not valid.".into(),
            ));
        }
        self.enqueue(
            models_dir,
            &note.repo.clone(),
            &note.revision.clone(),
            note.files,
        )
    }

    fn enqueue(
        &self,
        models_dir: PathBuf,
        repo: &str,
        revision: &str,
        files: Vec<RepoFile>,
    ) -> AppResult<u64> {
        let first = files
            .first()
            .ok_or_else(|| AppError::InvalidInput("Choose at least one file.".into()))?;
        let key = first.path.clone();
        let file = key.rsplit('/').next().unwrap_or(&key).to_owned();
        let mut inner = self.lock();
        let same = |job: &Job| job.info.repo == repo && job.info.files[0].path == key;
        if inner
            .jobs
            .iter()
            .any(|job| same(job) && is_active(&job.info.state))
        {
            return Err(AppError::InvalidInput(
                "That model is already downloading.".into(),
            ));
        }
        // An earlier paused, failed or finished entry for the same files is
        // replaced: the new one carries the latest listing and resumes from
        // the partial file on disk if the revision still matches.
        inner.jobs.retain(|job| !same(job));
        let id = inner.next_id;
        inner.next_id += 1;
        let total = files.iter().map(|f| f.size).sum();
        // Downloads land in <owner>/<repo>/, like Hugging Face's own layout.
        inner.jobs.push(Job {
            info: DownloadInfo {
                id,
                repo: repo.to_owned(),
                revision: revision.to_owned(),
                file,
                folder: repo.to_owned(),
                files,
                total,
                state: DownloadState::Queued,
            },
            control: Arc::new(AtomicU8::new(RUN)),
            wake: Arc::new(Notify::new()),
            models_dir,
        });
        broadcast(&mut inner);
        drop(inner);
        self.pump();
        Ok(id)
    }

    pub fn pause(&self, id: u64) {
        self.signal(id, PAUSE);
    }

    pub fn cancel(&self, id: u64) {
        self.signal(id, CANCEL);
    }

    fn signal(&self, id: u64, value: u8) {
        let mut inner = self.lock();
        if let Some(job) = inner.jobs.iter_mut().find(|job| job.info.id == id) {
            match (&job.info.state, value) {
                // Not running: change it here, nothing would read the flag.
                (DownloadState::Queued, PAUSE) => {
                    job.info.state = DownloadState::Paused { received: 0 };
                }
                (DownloadState::Queued, _) => {
                    job.info.state = DownloadState::Cancelled { received: 0 };
                }
                (DownloadState::Paused { received }, CANCEL) => {
                    job.info.state = DownloadState::Cancelled {
                        received: *received,
                    };
                }
                (state, _) if is_active(state) => {
                    job.control.store(value, Ordering::SeqCst);
                    job.wake.notify_one();
                }
                _ => {}
            }
        }
        broadcast(&mut inner);
    }

    pub fn resume(&self, id: u64) {
        let mut inner = self.lock();
        if let Some(job) = inner.jobs.iter_mut().find(|job| job.info.id == id)
            && matches!(
                job.info.state,
                DownloadState::Paused { .. }
                    | DownloadState::Failed { .. }
                    | DownloadState::Cancelled { .. }
            )
        {
            job.control.store(RUN, Ordering::SeqCst);
            job.info.state = DownloadState::Queued;
        }
        broadcast(&mut inner);
        drop(inner);
        self.pump();
    }

    /// Takes finished, failed or cancelled downloads off the list. Their
    /// files stay where they are.
    pub fn clear(&self, id: u64) {
        let mut inner = self.lock();
        inner
            .jobs
            .retain(|job| job.info.id != id || is_active(&job.info.state));
        broadcast(&mut inner);
    }

    /// Starts queued downloads while fewer than `PARALLEL` run.
    fn pump(&self) {
        let mut inner = self.lock();
        let running = inner
            .jobs
            .iter()
            .filter(|job| {
                matches!(
                    job.info.state,
                    DownloadState::Running { .. } | DownloadState::Verifying
                )
            })
            .count();
        let mut started = Vec::new();
        for job in inner.jobs.iter_mut() {
            if running + started.len() >= PARALLEL {
                break;
            }
            if job.info.state == DownloadState::Queued {
                job.info.state = DownloadState::Running {
                    received: 0,
                    bytes_per_second: 0,
                };
                started.push((
                    job.info.clone(),
                    job.control.clone(),
                    job.wake.clone(),
                    job.models_dir.clone(),
                ));
            }
        }
        if started.is_empty() {
            return;
        }
        broadcast(&mut inner);
        drop(inner);
        for (info, control, wake, dir) in started {
            let manager = self.clone();
            tauri::async_runtime::spawn(async move {
                let outcome = manager.run(&dir, &info, &control, &wake).await;
                manager.finish(info.id, outcome);
                manager.pump();
            });
        }
    }

    fn update(&self, id: u64, state: DownloadState) {
        let mut inner = self.lock();
        if let Some(job) = inner.jobs.iter_mut().find(|job| job.info.id == id) {
            job.info.state = state;
        }
        broadcast(&mut inner);
    }

    fn finish(&self, id: u64, outcome: Result<DownloadState, (String, u64)>) {
        let state = match outcome {
            Ok(state) => state,
            Err((message, received)) => DownloadState::Failed { message, received },
        };
        self.update(id, state);
    }

    async fn run(
        &self,
        models_dir: &Path,
        info: &DownloadInfo,
        control: &AtomicU8,
        wake: &Notify,
    ) -> Result<DownloadState, (String, u64)> {
        let fail = |message: String| (message, 0);
        let models = ModelsDir::existing(models_dir).map_err(|e| fail(e.to_string()))?;
        if !hf::valid_repo(&info.repo)
            || !valid_revision(&info.revision)
            || info.files.iter().any(|f| !hf::valid_file_path(&f.path))
        {
            return Err(fail(
                "The download names files Dockyard will not write.".into(),
            ));
        }

        // Skip files that are already in place, count partial files as done.
        let mut done_before = 0u64;
        let mut needed = 0u64;
        for file in &info.files {
            let rel = format!("{}/{}", info.folder, file.path);
            if let Ok(dest) = models.resolve(Path::new(&rel))
                && std::fs::metadata(&dest).is_ok_and(|m| m.len() == file.size)
            {
                done_before += file.size;
                continue;
            }
            let part_len = models
                .resolve(Path::new(&format!("{rel}.part")))
                .ok()
                .and_then(|p| std::fs::metadata(p).ok())
                // A part longer than the file will be started over.
                .map_or(0, |m| if m.len() > file.size { 0 } else { m.len() });
            done_before += part_len;
            needed += file.size - part_len;
        }
        // Other downloads still to come share the same disk.
        let others: u64 = self
            .lock()
            .jobs
            .iter()
            .filter(|job| job.info.id != info.id && is_active(&job.info.state))
            .map(|job| job.info.total.saturating_sub(received_of(&job.info.state)))
            .sum();
        let needed = needed + others;
        if let Some(free) = space::available(models.root())
            && free < needed + SPARE_BYTES
        {
            return Err(fail(format!(
                "Not enough disk space: this needs {} GB more and {} GB is free.",
                (needed + SPARE_BYTES).div_ceil(1_000_000_000),
                free / 1_000_000_000
            )));
        }

        let mut progress = Progress::new(self, info.id, done_before);
        for file in &info.files {
            let rel = format!("{}/{}", info.folder, file.path);
            match self
                .fetch_file(&models, info, file, &rel, control, wake, &mut progress)
                .await
            {
                Ok(FileOutcome::Done) => {}
                Ok(FileOutcome::Paused) => {
                    return Ok(DownloadState::Paused {
                        received: progress.received,
                    });
                }
                Ok(FileOutcome::Cancelled) => {
                    return Ok(DownloadState::Cancelled {
                        received: progress.received,
                    });
                }
                Err(message) => return Err((message, progress.received)),
            }
        }
        Ok(DownloadState::Done)
    }

    #[expect(
        clippy::too_many_arguments,
        reason = "each is a distinct input of one file transfer"
    )]
    async fn fetch_file(
        &self,
        models: &ModelsDir,
        info: &DownloadInfo,
        file: &RepoFile,
        rel: &str,
        control: &AtomicU8,
        wake: &Notify,
        progress: &mut Progress<'_>,
    ) -> Result<FileOutcome, String> {
        let parent = Path::new(rel).parent().unwrap_or(Path::new(""));
        ensure_dir(models, parent)
            .map_err(|e| format!("The folder for {rel} could not be created: {e}"))?;
        let dest = models.resolve(Path::new(rel)).map_err(|e| e.to_string())?;
        if std::fs::metadata(&dest).is_ok_and(|m| m.len() == file.size) {
            return Ok(FileOutcome::Done);
        }
        let part = models
            .resolve(Path::new(&format!("{rel}.part")))
            .map_err(|e| e.to_string())?;
        let note = models
            .resolve(Path::new(&format!("{rel}.part.json")))
            .map_err(|e| e.to_string())?;
        // A partial file from another revision cannot be continued.
        let earlier: Option<PartNote> = std::fs::read(&note)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok());
        let same_revision = earlier.is_none_or(|n| n.revision == info.revision);

        // Hash what is already on disk, then continue from there.
        let mut hasher = Sha256::new();
        let mut have = 0u64;
        if same_revision && let Ok(mut existing) = tokio::fs::File::open(&part).await {
            let mut buf = vec![0u8; 1 << 20];
            loop {
                if control.load(Ordering::SeqCst) != RUN {
                    return Ok(stopped(control));
                }
                let n = existing.read(&mut buf).await.map_err(|e| e.to_string())?;
                if n == 0 {
                    break;
                }
                hasher.update(&buf[..n]);
                have += n as u64;
            }
        }
        if have > file.size {
            // Longer than the real file: it is not this file. Start over.
            hasher = Sha256::new();
            have = 0;
        }

        let url = format!(
            "{}/{}/resolve/{}/{}",
            self.base_url, info.repo, info.revision, file.path
        );
        let mut request = hf::client().get(&url);
        if have > 0 && have < file.size {
            request = request.header(reqwest::header::RANGE, format!("bytes={have}-"));
        }
        let response = if have == file.size {
            None
        } else {
            let response = tokio::select! {
                response = request.send() => response
                    .map_err(|e| format!("The download could not start: {e}."))?,
                () = wake.notified() => return Ok(stopped(control)),
            };
            match response.status().as_u16() {
                200 | 206 => Some(response),
                401 | 403 => {
                    return Err("Hugging Face refused the download. This model may need you to accept its licence on huggingface.co first.".into());
                }
                code => return Err(format!("Hugging Face answered {code} for {}.", file.path)),
            }
        };

        if let Some(response) = response {
            // Only now is there something worth noting for a later resume.
            let note_body = serde_json::to_vec_pretty(&PartNote {
                repo: info.repo.clone(),
                revision: info.revision.clone(),
                files: info.files.clone(),
            })
            .map_err(|e| e.to_string())?;
            std::fs::write(&note, note_body)
                .map_err(|e| format!("{rel} could not be prepared: {e}."))?;
            let resumed = response.status().as_u16() == 206;
            if !resumed && have > 0 {
                // The server ignored the range: start the file over.
                progress.received = progress.received.saturating_sub(have);
                hasher = Sha256::new();
                have = 0;
            }
            let mut out = tokio::fs::OpenOptions::new()
                .create(true)
                .write(true)
                .append(resumed)
                .truncate(!resumed)
                .open(&part)
                .await
                .map_err(|e| format!("{rel}.part could not be opened: {e}."))?;
            let mut stream = response.bytes_stream();
            loop {
                if control.load(Ordering::SeqCst) != RUN {
                    out.flush().await.ok();
                    return Ok(stopped(control));
                }
                // Wait for data or for Pause/Cancel, whichever comes first.
                let chunk = tokio::select! {
                    chunk = stream.next() => chunk,
                    () = wake.notified() => continue,
                };
                let Some(chunk) = chunk else { break };
                let chunk = chunk.map_err(|e| {
                    format!("The connection dropped: {e}. Resume to continue where it stopped.")
                })?;
                if have + chunk.len() as u64 > file.size {
                    return Err(format!(
                        "{} is larger than Hugging Face said it would be.",
                        file.path
                    ));
                }
                out.write_all(&chunk)
                    .await
                    .map_err(|e| format!("{rel}.part could not be written: {e}."))?;
                hasher.update(&chunk);
                have += chunk.len() as u64;
                progress.add(chunk.len() as u64);
            }
            out.flush().await.map_err(|e| e.to_string())?;
            out.sync_all().await.map_err(|e| e.to_string())?;
        }

        self.update(progress.id, DownloadState::Verifying);
        if have != file.size {
            return Err(format!(
                "{} stopped at {have} of {} bytes. Resume to finish it.",
                file.path, file.size
            ));
        }
        let digest = hasher.finalize();
        let hex: String = digest.iter().map(|b| format!("{b:02x}")).collect();
        if hex != file.sha256 {
            // A corrupt file must not be resumed from either.
            let _ = std::fs::remove_file(&part);
            let _ = std::fs::remove_file(&note);
            return Err(format!(
                "{} failed its SHA-256 check and was discarded. Try the download again.",
                file.path
            ));
        }
        std::fs::rename(&part, &dest)
            .map_err(|e| format!("{rel} could not be put in place: {e}."))?;
        let _ = std::fs::remove_file(&note);
        Ok(FileOutcome::Done)
    }
}

/// What a Pause or Cancel flag means for the current file.
fn stopped(control: &AtomicU8) -> FileOutcome {
    if control.load(Ordering::SeqCst) == CANCEL {
        FileOutcome::Cancelled
    } else {
        FileOutcome::Paused
    }
}

fn received_of(state: &DownloadState) -> u64 {
    match state {
        DownloadState::Running { received, .. }
        | DownloadState::Paused { received }
        | DownloadState::Failed { received, .. }
        | DownloadState::Cancelled { received } => *received,
        DownloadState::Queued => 0,
        DownloadState::Verifying | DownloadState::Done => u64::MAX,
    }
}

/// Creates `dir` below the models folder one level at a time, checking each
/// level, so a link inside the folder cannot lead the creation outside it.
fn ensure_dir(models: &ModelsDir, dir: &Path) -> Result<(), String> {
    let mut current = PathBuf::new();
    for part in dir.components() {
        current.push(part);
        let path = models.resolve(&current).map_err(|e| e.to_string())?;
        if !path.is_dir() {
            std::fs::create_dir(&path).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

enum FileOutcome {
    Done,
    Paused,
    Cancelled,
}

/// Running totals for one download, reported a few times a second.
struct Progress<'a> {
    manager: &'a DownloadManager,
    id: u64,
    received: u64,
    window_start: Instant,
    window_bytes: u64,
    speed: u64,
    last_sent: Instant,
}

impl<'a> Progress<'a> {
    fn new(manager: &'a DownloadManager, id: u64, received: u64) -> Self {
        let now = Instant::now();
        Self {
            manager,
            id,
            received,
            window_start: now,
            window_bytes: 0,
            speed: 0,
            last_sent: now,
        }
    }

    fn add(&mut self, bytes: u64) {
        self.received += bytes;
        self.window_bytes += bytes;
        let elapsed = self.window_start.elapsed();
        if elapsed >= Duration::from_secs(1) {
            // Smooth the speed so the time left does not jump around.
            let now = (self.window_bytes as f64 / elapsed.as_secs_f64()) as u64;
            self.speed = if self.speed == 0 {
                now
            } else {
                (self.speed * 7 + now * 3) / 10
            };
            self.window_start = Instant::now();
            self.window_bytes = 0;
        }
        if self.last_sent.elapsed() >= PROGRESS_EVERY {
            self.flush();
        }
    }

    fn flush(&mut self) {
        self.last_sent = Instant::now();
        self.manager.update(
            self.id,
            DownloadState::Running {
                received: self.received,
                bytes_per_second: self.speed,
            },
        );
    }
}

fn snapshot(inner: &Inner) -> Vec<DownloadInfo> {
    inner.jobs.iter().map(|job| job.info.clone()).collect()
}

fn broadcast(inner: &mut Inner) {
    let event = DownloadEvent::Snapshot {
        downloads: snapshot(inner),
    };
    inner
        .subscribers
        .retain(|(_, channel)| channel.send(event.clone()).is_ok());
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    /// Serves `body` for each request, honouring `Range: bytes=N-`, and
    /// returns the requests it answered.
    fn serve(body: Vec<u8>, requests: usize) -> (String, std::thread::JoinHandle<Vec<String>>) {
        serve_with(body, requests, true)
    }

    fn serve_with(
        body: Vec<u8>,
        requests: usize,
        honour_range: bool,
    ) -> (String, std::thread::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let handle = std::thread::spawn(move || {
            let mut seen = Vec::new();
            for _ in 0..requests {
                let (mut socket, _) = listener.accept().unwrap();
                let mut buf = [0u8; 4096];
                let n = socket.read(&mut buf).unwrap();
                let request = String::from_utf8_lossy(&buf[..n]).to_string();
                let start = request
                    .lines()
                    .find_map(|l| {
                        l.to_lowercase()
                            .strip_prefix("range: bytes=")
                            .map(str::to_owned)
                    })
                    .and_then(|r| r.trim_end_matches('-').parse::<usize>().ok());
                let start = start.filter(|_| honour_range);
                let (status, slice) = match start {
                    Some(from) => ("206 Partial Content", &body[from..]),
                    None => ("200 OK", &body[..]),
                };
                let head = format!(
                    "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    slice.len()
                );
                socket.write_all(head.as_bytes()).unwrap();
                socket.write_all(slice).unwrap();
                seen.push(request);
            }
            seen
        });
        (base, handle)
    }

    fn sha(bytes: &[u8]) -> String {
        Sha256::digest(bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect()
    }

    fn manager(base: String) -> DownloadManager {
        DownloadManager {
            base_url: base,
            ..DownloadManager::new()
        }
    }

    fn info(files: Vec<RepoFile>) -> DownloadInfo {
        DownloadInfo {
            id: 1,
            repo: "org/repo".into(),
            revision: "main".into(),
            file: files[0].path.clone(),
            folder: "org/repo".into(),
            total: files.iter().map(|f| f.size).sum(),
            files,
            state: DownloadState::Queued,
        }
    }

    fn run(
        manager: &DownloadManager,
        dir: &Path,
        info: &DownloadInfo,
    ) -> Result<DownloadState, (String, u64)> {
        let control = AtomicU8::new(RUN);
        let wake = Notify::new();
        tauri::async_runtime::block_on(manager.run(dir, info, &control, &wake))
    }

    #[test]
    fn downloads_verifies_and_renames() {
        let body: Vec<u8> = (0..200_000u32).map(|i| (i % 251) as u8).collect();
        let (base, server) = serve(body.clone(), 1);
        let dir = tempfile::tempdir().unwrap();
        let file = RepoFile {
            path: "m-Q4_K_M.gguf".into(),
            size: body.len() as u64,
            sha256: sha(&body),
        };
        assert_eq!(
            run(&manager(base), dir.path(), &info(vec![file])),
            Ok(DownloadState::Done)
        );
        server.join().unwrap();
        assert_eq!(
            std::fs::read(dir.path().join("org/repo/m-Q4_K_M.gguf")).unwrap(),
            body
        );
        assert!(!dir.path().join("org/repo/m-Q4_K_M.gguf.part").exists());
        assert!(!dir.path().join("org/repo/m-Q4_K_M.gguf.part.json").exists());
    }

    #[test]
    fn resumes_a_partial_file_with_a_range_request() {
        let body: Vec<u8> = (0..100_000u32).map(|i| (i % 13) as u8).collect();
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("org/repo")).unwrap();
        std::fs::write(dir.path().join("org/repo/m.gguf.part"), &body[..40_000]).unwrap();
        let (base, server) = serve(body.clone(), 1);
        let file = RepoFile {
            path: "m.gguf".into(),
            size: body.len() as u64,
            sha256: sha(&body),
        };
        assert_eq!(
            run(&manager(base), dir.path(), &info(vec![file])),
            Ok(DownloadState::Done)
        );
        let requests = server.join().unwrap();
        assert!(requests[0].to_lowercase().contains("range: bytes=40000-"));
        assert_eq!(
            std::fs::read(dir.path().join("org/repo/m.gguf")).unwrap(),
            body
        );
    }

    #[test]
    fn a_wrong_checksum_discards_the_file() {
        let body = vec![7u8; 5_000];
        let (base, server) = serve(body.clone(), 1);
        let dir = tempfile::tempdir().unwrap();
        let file = RepoFile {
            path: "m.gguf".into(),
            size: body.len() as u64,
            sha256: sha(b"something else"),
        };
        let outcome = run(&manager(base), dir.path(), &info(vec![file]));
        server.join().unwrap();
        assert!(
            matches!(outcome, Err((ref message, _)) if message.contains("SHA-256")),
            "{outcome:?}"
        );
        assert!(!dir.path().join("org/repo/m.gguf").exists());
        assert!(!dir.path().join("org/repo/m.gguf.part").exists());
    }

    #[test]
    fn skips_files_already_in_place() {
        let body = vec![1u8; 1_000];
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("org/repo")).unwrap();
        std::fs::write(dir.path().join("org/repo/m.gguf"), &body).unwrap();
        // Nothing listens here: nothing must be fetched.
        let file = RepoFile {
            path: "m.gguf".into(),
            size: 1_000,
            sha256: sha(&body),
        };
        assert_eq!(
            run(
                &manager("http://127.0.0.1:9".into()),
                dir.path(),
                &info(vec![file])
            ),
            Ok(DownloadState::Done)
        );
    }

    #[test]
    fn starts_over_when_the_server_ignores_the_range() {
        let body: Vec<u8> = (0..50_000u32).map(|i| (i % 7) as u8).collect();
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("org/repo")).unwrap();
        // A partial file with the wrong bytes: only a full restart can pass.
        std::fs::write(dir.path().join("org/repo/m.gguf.part"), vec![9u8; 20_000]).unwrap();
        let (base, server) = serve_with(body.clone(), 1, false);
        let file = RepoFile {
            path: "m.gguf".into(),
            size: body.len() as u64,
            sha256: sha(&body),
        };
        assert_eq!(
            run(&manager(base), dir.path(), &info(vec![file])),
            Ok(DownloadState::Done)
        );
        server.join().unwrap();
        assert_eq!(
            std::fs::read(dir.path().join("org/repo/m.gguf")).unwrap(),
            body
        );
    }

    #[test]
    fn a_partial_file_longer_than_the_real_one_is_replaced() {
        let body = vec![3u8; 10_000];
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("org/repo")).unwrap();
        std::fs::write(dir.path().join("org/repo/m.gguf.part"), vec![3u8; 15_000]).unwrap();
        let (base, server) = serve(body.clone(), 1);
        let file = RepoFile {
            path: "m.gguf".into(),
            size: body.len() as u64,
            sha256: sha(&body),
        };
        assert_eq!(
            run(&manager(base), dir.path(), &info(vec![file])),
            Ok(DownloadState::Done)
        );
        let requests = server.join().unwrap();
        assert!(!requests[0].to_lowercase().contains("range:"));
    }

    #[test]
    fn pause_keeps_the_partial_file() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("org/repo")).unwrap();
        std::fs::write(dir.path().join("org/repo/m.gguf.part"), vec![1u8; 4_000]).unwrap();
        let file = RepoFile {
            path: "m.gguf".into(),
            size: 10_000,
            sha256: "0".repeat(64),
        };
        let control = AtomicU8::new(PAUSE);
        let wake = Notify::new();
        let outcome = tauri::async_runtime::block_on(manager("http://127.0.0.1:9".into()).run(
            dir.path(),
            &info(vec![file]),
            &control,
            &wake,
        ));
        assert!(
            matches!(outcome, Ok(DownloadState::Paused { .. })),
            "{outcome:?}"
        );
        assert!(dir.path().join("org/repo/m.gguf.part").exists());
    }

    #[test]
    fn a_new_request_replaces_a_finished_entry() {
        let dir = tempfile::tempdir().unwrap();
        let manager = DownloadManager::new();
        let files = vec![RepoFile {
            path: "m.gguf".into(),
            size: 1,
            sha256: "0".repeat(64),
        }];
        let first = manager
            .enqueue(dir.path().into(), "org/repo", "main", files.clone())
            .unwrap();
        manager.update(first, DownloadState::Done);
        let second = manager
            .enqueue(dir.path().into(), "org/repo", "main", files)
            .unwrap();
        assert_ne!(first, second);
        let inner = manager.lock();
        assert_eq!(inner.jobs.len(), 1);
        assert_eq!(inner.jobs[0].info.id, second);
    }
}
