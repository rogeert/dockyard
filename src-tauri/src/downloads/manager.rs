//! The download queue. Files stream to `<name>.part` with the SHA-256
//! computed on the way, resume with HTTP Range, and are renamed into place
//! only after size and checksum match. A paused, cancelled or failed
//! download keeps its `.part` file and a small `.part.json` note saying where
//! it came from, so it can resume later, even after Dockyard restarts.

use super::hf::{self, RepoFile};
use super::space;
use crate::error::{AppError, AppResult};
use crate::origins::{Origin, OriginStore};
use crate::paths::ModelsDir;
use crate::store::now_ms;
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
    /// Place in the line of waiting downloads, counting from 1; nothing
    /// unless the download is queued. Filled in when the list is sent.
    pub queue_position: Option<u32>,
    /// Set when this download replaces the files of an installed model: the
    /// model's id. The new files are checked first and swapped in together.
    #[serde(skip)]
    pub replace: Option<String>,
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
    /// For an update of an installed model: the model's id, so a resume
    /// after a restart still swaps the files in together.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replace: Option<String>,
}

fn valid_replace(replace: &Option<String>) -> bool {
    replace
        .as_ref()
        .is_none_or(|id| !id.is_empty() && id.len() <= 1024 && !id.chars().any(char::is_control))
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
    /// Where finished downloads are recorded, for update checks.
    origins: Option<OriginStore>,
    /// Whether the server has a model (by id) loaded, which must not have
    /// its files replaced.
    in_use: Option<InUse>,
    /// The lock a server start and a delete hold, so a swap of installed
    /// files cannot interleave with either.
    disk: Option<Arc<Mutex<()>>>,
}

type InUse = Arc<dyn Fn(&str) -> bool + Send + Sync>;

/// What a started download needs to run on its own task.
type Started = (DownloadInfo, Arc<AtomicU8>, Arc<Notify>, PathBuf);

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
            origins: None,
            in_use: None,
            disk: None,
        }
    }

    pub fn with_disk(mut self, disk: Arc<Mutex<()>>) -> Self {
        self.disk = Some(disk);
        self
    }

    pub fn with_origins(mut self, origins: OriginStore) -> Self {
        self.origins = Some(origins);
        self
    }

    pub fn with_in_use(mut self, in_use: impl Fn(&str) -> bool + Send + Sync + 'static) -> Self {
        self.in_use = Some(Arc::new(in_use));
        self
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
        self.add_files(models_dir, repo, paths, None).await
    }

    /// Queues newer versions of an installed model's files. They download
    /// beside the old ones and replace them only once every file has passed
    /// its checksum.
    pub async fn add_replacing(
        &self,
        models_dir: PathBuf,
        repo: &str,
        paths: &[String],
        model_id: &str,
    ) -> AppResult<u64> {
        self.add_files(models_dir, repo, paths, Some(model_id.to_owned()))
            .await
    }

    async fn add_files(
        &self,
        models_dir: PathBuf,
        repo: &str,
        paths: &[String],
        replace: Option<String>,
    ) -> AppResult<u64> {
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
        self.enqueue(models_dir, repo, &info.revision, files, replace)
    }

    /// Queues a download again from the note beside a partial file.
    pub fn resume_partial(&self, models_dir: PathBuf, part_rel: &str) -> AppResult<u64> {
        let note = read_note(&models_dir, part_rel)?;
        self.enqueue(
            models_dir,
            &note.repo.clone(),
            &note.revision.clone(),
            note.files,
            note.replace,
        )
    }

    fn enqueue(
        &self,
        models_dir: PathBuf,
        repo: &str,
        revision: &str,
        files: Vec<RepoFile>,
        replace: Option<String>,
    ) -> AppResult<u64> {
        let first = files
            .first()
            .ok_or_else(|| AppError::InvalidInput("Choose at least one file.".into()))?;
        let key = first.path.clone();
        let file = key.rsplit('/').next().unwrap_or(&key).to_owned();
        let mut inner = self.lock();
        // Two downloads are the same when they write any file in common.
        let same = |job: &Job| {
            job.info.repo == repo
                && job
                    .info
                    .files
                    .iter()
                    .any(|f| files.iter().any(|new| new.path == f.path))
        };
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
                queue_position: None,
                replace,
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
        let mut started: Vec<Started> = Vec::new();
        for job in inner.jobs.iter_mut() {
            if running + started.len() >= PARALLEL {
                break;
            }
            if job.info.state == DownloadState::Queued {
                started.push(start(job));
            }
        }
        if started.is_empty() {
            return;
        }
        broadcast(&mut inner);
        drop(inner);
        for job in started {
            self.spawn(job);
        }
    }

    fn spawn(&self, (info, control, wake, dir): Started) {
        let manager = self.clone();
        tauri::async_runtime::spawn(async move {
            let outcome = manager.run(&dir, &info, &control, &wake).await;
            manager.finish(info.id, outcome);
            manager.pump();
        });
    }

    /// Moves a waiting download up (negative `delta`) or down the line of
    /// waiting downloads. Anything that is not waiting stays where it is.
    pub fn move_download(&self, id: u64, delta: i32) {
        let mut inner = self.lock();
        move_among(
            &mut inner.jobs,
            |job| job.info.state == DownloadState::Queued,
            |job| job.info.id == id,
            delta,
        );
        broadcast(&mut inner);
    }

    /// Starts a waiting download now, even when that goes past the usual
    /// number of simultaneous downloads.
    pub fn start_now(&self, id: u64) {
        let mut inner = self.lock();
        let Some(job) = inner
            .jobs
            .iter_mut()
            .find(|job| job.info.id == id && job.info.state == DownloadState::Queued)
        else {
            return;
        };
        let started = start(job);
        broadcast(&mut inner);
        drop(inner);
        self.spawn(started);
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
            if info.replace.is_none()
                && let Ok(dest) = models.resolve(Path::new(&rel))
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
        let mut staged: Vec<(String, &RepoFile)> = Vec::new();
        for file in &info.files {
            let rel = format!("{}/{}", info.folder, file.path);
            match self
                .fetch_file(&models, info, file, &rel, control, wake, &mut progress)
                .await
            {
                Ok(FileOutcome::Done) => {}
                Ok(FileOutcome::Staged) => staged.push((rel, file)),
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
        if let Some(model_id) = &info.replace {
            // Every new file has passed its checksum; swap them in together,
            // unless the server has loaded the model while they downloaded.
            let rels: Vec<String> = staged.iter().map(|(rel, _)| rel.clone()).collect();
            let (manager, models, model_id) = (self.clone(), models.clone(), model_id.clone());
            // Blocking: it takes the disk lock and may ask the server to unload.
            tauri::async_runtime::spawn_blocking(move || {
                manager.swap_locked(&models, &model_id, &rels)
            })
            .await
            .map_err(|e| {
                (
                    format!("The update stopped unexpectedly: {e}."),
                    progress.received,
                )
            })?
            .map_err(|message| (message, progress.received))?;
            for (rel, file) in staged {
                self.record_origin(info, file, &rel);
            }
        }
        Ok(DownloadState::Done)
    }

    /// Checks the model is not in use and swaps the files, all under the
    /// disk lock that starting the server and deleting also take.
    fn swap_locked(
        &self,
        models: &ModelsDir,
        model_id: &str,
        rels: &[String],
    ) -> Result<(), String> {
        let _turn = self
            .disk
            .as_ref()
            .map(|d| d.lock().unwrap_or_else(|poisoned| poisoned.into_inner()));
        if self.in_use.as_ref().is_some_and(|in_use| in_use(model_id)) {
            let name = model_id.rsplit('/').next().unwrap_or(model_id);
            return Err(format!(
                "Unload {name} first, then resume this update. The new files are ready."
            ));
        }
        swap_files(models, rels)
    }

    fn record_origin(&self, info: &DownloadInfo, file: &RepoFile, rel: &str) {
        if let Some(origins) = &self.origins {
            origins.record(
                rel,
                Origin {
                    repo: info.repo.clone(),
                    path: file.path.clone(),
                    sha256: file.sha256.clone(),
                    size: file.size,
                    downloaded_at: now_ms(),
                },
            );
        }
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
        if info.replace.is_some() {
            // An installed file of the same size can still be the old
            // version: only the same checksum means it is already current.
            if installed_matches(&dest, file, control).await {
                return Ok(FileOutcome::Done);
            }
        } else if std::fs::metadata(&dest).is_ok_and(|m| m.len() == file.size) {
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
                replace: info.replace.clone(),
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
        if info.replace.is_some() {
            // Left beside the old file until every file of the model is ready.
            return Ok(FileOutcome::Staged);
        }
        std::fs::rename(&part, &dest)
            .map_err(|e| format!("{rel} could not be put in place: {e}."))?;
        let _ = std::fs::remove_file(&note);
        self.record_origin(info, file, rel);
        Ok(FileOutcome::Done)
    }
}

/// Whether the file in place has this checksum.
async fn installed_matches(dest: &Path, file: &RepoFile, control: &AtomicU8) -> bool {
    if std::fs::metadata(dest).is_ok_and(|m| m.len() != file.size) {
        return false;
    }
    let Ok(mut existing) = tokio::fs::File::open(dest).await else {
        return false;
    };
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        if control.load(Ordering::SeqCst) != RUN {
            return false;
        }
        match existing.read(&mut buf).await {
            Ok(0) => break,
            Ok(n) => hasher.update(&buf[..n]),
            Err(_) => return false,
        }
    }
    let hex: String = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    hex == file.sha256
}

/// Reads and checks the note beside a partial file.
fn read_note(models_dir: &Path, part_rel: &str) -> AppResult<PartNote> {
    let models = ModelsDir::existing(models_dir)?;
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
        || !valid_replace(&note.replace)
    {
        return Err(AppError::InvalidInput(
            "The download note is not valid.".into(),
        ));
    }
    Ok(note)
}

/// Puts every verified `.part` file in place of the installed file, all or
/// nothing: each installed file is first renamed to `<name>.old`, and if any
/// step fails the old files are put back and the new ones return to `.part`.
fn swap_files(models: &ModelsDir, rels: &[String]) -> Result<(), String> {
    struct Item {
        rel: String,
        dest: PathBuf,
        part: PathBuf,
        old: PathBuf,
        note: PathBuf,
    }
    let mut items = Vec::new();
    for rel in rels {
        let resolve = |suffix: &str| {
            models
                .resolve(Path::new(&format!("{rel}{suffix}")))
                .map_err(|e| e.to_string())
        };
        items.push(Item {
            rel: rel.clone(),
            dest: resolve("")?,
            part: resolve(".part")?,
            old: resolve(".old")?,
            note: resolve(".part.json")?,
        });
    }
    // A crash between the two steps leaves the only copy as `.old`: restore it
    // before anything else, and drop `.old` files that are just leftovers.
    for item in &items {
        if item.old.exists() {
            if item.dest.exists() {
                let _ = std::fs::remove_file(&item.old);
            } else {
                std::fs::rename(&item.old, &item.dest)
                    .map_err(|e| format!("{} could not be restored: {e}.", item.rel))?;
            }
        }
        if !item.part.exists() {
            return Err(format!("The new file for {} is missing.", item.rel));
        }
    }
    let mut moved: Vec<&Item> = Vec::new();
    let mut placed: Vec<&Item> = Vec::new();
    let outcome = (|| {
        for item in &items {
            if item.dest.exists() {
                std::fs::rename(&item.dest, &item.old).map_err(|e| {
                    format!(
                        "{} could not be put in place: {e}. If the model is loaded, unload it first.",
                        item.rel
                    )
                })?;
                moved.push(item);
            }
        }
        for item in &items {
            std::fs::rename(&item.part, &item.dest)
                .map_err(|e| format!("{} could not be put in place: {e}.", item.rel))?;
            placed.push(item);
        }
        Ok::<(), String>(())
    })();
    if let Err(message) = outcome {
        for item in placed {
            let _ = std::fs::rename(&item.dest, &item.part);
        }
        for item in moved {
            let _ = std::fs::rename(&item.old, &item.dest);
        }
        return Err(format!("{message} The old version is untouched."));
    }
    for item in &items {
        let _ = std::fs::remove_file(&item.old);
        let _ = std::fs::remove_file(&item.note);
    }
    Ok(())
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
    /// Downloaded and verified, waiting beside the old file to replace it.
    Staged,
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

/// Marks a waiting download as running and returns what its task needs.
fn start(job: &mut Job) -> Started {
    job.info.state = DownloadState::Running {
        received: 0,
        bytes_per_second: 0,
    };
    (
        job.info.clone(),
        job.control.clone(),
        job.wake.clone(),
        job.models_dir.clone(),
    )
}

/// Moves the item matching `is_target` by `delta` places among the items
/// matching `is_member`, leaving every other item where it is.
fn move_among<T>(
    items: &mut Vec<T>,
    is_member: impl Fn(&T) -> bool,
    is_target: impl Fn(&T) -> bool,
    delta: i32,
) {
    let slots: Vec<usize> = (0..items.len()).filter(|&i| is_member(&items[i])).collect();
    let Some(from) = slots.iter().position(|&i| is_target(&items[i])) else {
        return;
    };
    let last = slots.len() as i64 - 1;
    let to = (from as i64 + i64::from(delta)).clamp(0, last) as usize;
    if to == from {
        return;
    }
    let item = items.remove(slots[from]);
    items.insert(slots[to], item);
}

fn snapshot(inner: &Inner) -> Vec<DownloadInfo> {
    let mut waiting = 0;
    inner
        .jobs
        .iter()
        .map(|job| {
            let mut info = job.info.clone();
            info.queue_position = (info.state == DownloadState::Queued).then(|| {
                waiting += 1;
                waiting
            });
            info
        })
        .collect()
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
            queue_position: None,
            replace: None,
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
            .enqueue(dir.path().into(), "org/repo", "main", files.clone(), None)
            .unwrap();
        manager.update(first, DownloadState::Done);
        let second = manager
            .enqueue(dir.path().into(), "org/repo", "main", files, None)
            .unwrap();
        assert_ne!(first, second);
        let inner = manager.lock();
        assert_eq!(inner.jobs.len(), 1);
        assert_eq!(inner.jobs[0].info.id, second);
    }

    fn manager_with_origins(base: String, dir: &Path) -> (DownloadManager, OriginStore) {
        let origins = OriginStore::load(dir.join("origins.json"));
        let manager = DownloadManager {
            base_url: base,
            ..DownloadManager::new()
        }
        .with_origins(origins.clone());
        (manager, origins)
    }

    #[test]
    fn records_where_a_verified_file_came_from() {
        let body = vec![5u8; 3_000];
        let (base, server) = serve(body.clone(), 1);
        let dir = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let (manager, origins) = manager_with_origins(base, data.path());
        let file = RepoFile {
            path: "sub/m.gguf".into(),
            size: body.len() as u64,
            sha256: sha(&body),
        };
        assert_eq!(
            run(&manager, dir.path(), &info(vec![file.clone()])),
            Ok(DownloadState::Done)
        );
        server.join().unwrap();
        let all = origins.all();
        let origin = &all["org/repo/sub/m.gguf"];
        assert_eq!(origin.repo, "org/repo");
        assert_eq!(origin.path, "sub/m.gguf");
        assert_eq!(origin.sha256, file.sha256);
        assert!(origin.downloaded_at > 0);
    }

    #[test]
    fn a_file_already_in_place_gets_no_origin() {
        let body = vec![1u8; 1_000];
        let dir = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("org/repo")).unwrap();
        std::fs::write(dir.path().join("org/repo/m.gguf"), &body).unwrap();
        let (manager, origins) = manager_with_origins("http://127.0.0.1:9".into(), data.path());
        let file = RepoFile {
            path: "m.gguf".into(),
            size: 1_000,
            sha256: sha(&body),
        };
        assert_eq!(
            run(&manager, dir.path(), &info(vec![file])),
            Ok(DownloadState::Done)
        );
        assert!(origins.all().is_empty());
    }

    fn update_info(files: Vec<RepoFile>) -> DownloadInfo {
        DownloadInfo {
            replace: Some("org/repo/m-00001-of-00002.gguf".into()),
            ..info(files)
        }
    }

    #[test]
    fn an_update_replaces_the_old_files_only_after_every_file_verifies() {
        let new_a = vec![2u8; 4_000];
        let new_b = vec![3u8; 4_000];
        let dir = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("org/repo")).unwrap();
        // The old files have the same size as the new ones.
        std::fs::write(dir.path().join("org/repo/a.gguf"), vec![9u8; 4_000]).unwrap();
        std::fs::write(dir.path().join("org/repo/b.gguf"), vec![9u8; 4_000]).unwrap();
        // The server sends the first file's bytes for both requests.
        let (base, server) = serve(new_a.clone(), 2);
        let (manager, origins) = manager_with_origins(base, data.path());
        let good = RepoFile {
            path: "a.gguf".into(),
            size: 4_000,
            sha256: sha(&new_a),
        };
        // The second file will fail its checksum.
        let bad = RepoFile {
            path: "b.gguf".into(),
            size: 4_000,
            sha256: sha(&new_b),
        };
        let outcome = run(&manager, dir.path(), &update_info(vec![good.clone(), bad]));
        assert!(
            matches!(outcome, Err((ref m, _)) if m.contains("SHA-256")),
            "{outcome:?}"
        );
        server.join().unwrap();
        // Nothing was swapped in: the first file is still staged beside the old one.
        assert_eq!(
            std::fs::read(dir.path().join("org/repo/a.gguf")).unwrap(),
            vec![9u8; 4_000]
        );
        assert!(dir.path().join("org/repo/a.gguf.part").exists());
        assert!(origins.all().is_empty());
    }

    #[test]
    fn a_verified_update_swaps_in_and_updates_the_origin() {
        let new = vec![2u8; 4_000];
        let dir = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("org/repo")).unwrap();
        std::fs::write(dir.path().join("org/repo/a.gguf"), vec![9u8; 4_000]).unwrap();
        let (base, server) = serve(new.clone(), 1);
        let (manager, origins) = manager_with_origins(base, data.path());
        let file = RepoFile {
            path: "a.gguf".into(),
            size: 4_000,
            sha256: sha(&new),
        };
        assert_eq!(
            run(&manager, dir.path(), &update_info(vec![file.clone()])),
            Ok(DownloadState::Done)
        );
        server.join().unwrap();
        assert_eq!(
            std::fs::read(dir.path().join("org/repo/a.gguf")).unwrap(),
            new
        );
        assert!(!dir.path().join("org/repo/a.gguf.part").exists());
        assert_eq!(origins.all()["org/repo/a.gguf"].sha256, file.sha256);
    }

    #[test]
    fn an_update_waits_while_the_model_is_loaded() {
        let new = vec![2u8; 1_000];
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("org/repo")).unwrap();
        std::fs::write(dir.path().join("org/repo/a.gguf"), vec![9u8; 1_000]).unwrap();
        let (base, server) = serve(new.clone(), 1);
        let manager = manager(base).with_in_use(|id| id == "org/repo/m-00001-of-00002.gguf");
        let file = RepoFile {
            path: "a.gguf".into(),
            size: 1_000,
            sha256: sha(&new),
        };
        let outcome = run(&manager, dir.path(), &update_info(vec![file]));
        server.join().unwrap();
        assert!(
            matches!(outcome, Err((ref m, _)) if m.starts_with("Unload m-00001-of-00002.gguf first")),
            "{outcome:?}"
        );
        // The old file is untouched and the new one is ready to be swapped in.
        assert_eq!(
            std::fs::read(dir.path().join("org/repo/a.gguf")).unwrap(),
            vec![9u8; 1_000]
        );
        assert!(dir.path().join("org/repo/a.gguf.part").exists());
    }

    fn chars(text: &str) -> Vec<char> {
        text.chars().collect()
    }

    #[test]
    fn moves_only_among_the_waiting() {
        // Letters are waiting, digits are not; only the order of the letters
        // is meaningful.
        let waiting = |c: &char| c.is_alphabetic();
        let order = |items: &[char]| items.iter().filter(|c| waiting(c)).collect::<String>();
        let mut items = chars("a1bc2d");
        move_among(&mut items, waiting, |c| *c == 'd', -2);
        assert_eq!(order(&items), "adbc");
        move_among(&mut items, waiting, |c| *c == 'a', 1);
        assert_eq!(order(&items), "dabc");
        // Past either end stops at the end; a missing or fixed item is ignored.
        move_among(&mut items, waiting, |c| *c == 'c', 9);
        assert_eq!(order(&items), "dabc");
        move_among(&mut items, waiting, |c| *c == 'd', -9);
        assert_eq!(order(&items), "dabc");
        move_among(&mut items, waiting, |c| *c == 'a', 2);
        assert_eq!(order(&items), "dbca");
        let before = items.clone();
        move_among(&mut items, waiting, |c| *c == '1', 1);
        move_among(&mut items, waiting, |c| *c == 'z', 1);
        assert_eq!(items, before);
        assert_eq!(items.len(), 6);
    }

    fn job(id: u64, state: DownloadState) -> Job {
        let mut downloading = info(vec![RepoFile {
            path: format!("{id}.gguf"),
            size: 1,
            sha256: "0".repeat(64),
        }]);
        downloading.id = id;
        downloading.state = state;
        Job {
            info: downloading,
            control: Arc::new(AtomicU8::new(RUN)),
            wake: Arc::new(Notify::new()),
            models_dir: PathBuf::new(),
        }
    }

    #[test]
    fn waiting_downloads_know_their_place_in_line() {
        let running = DownloadState::Running {
            received: 0,
            bytes_per_second: 0,
        };
        let manager = DownloadManager::new();
        {
            let mut inner = manager.lock();
            inner.jobs = vec![
                job(1, running.clone()),
                job(2, DownloadState::Queued),
                job(3, DownloadState::Done),
                job(4, DownloadState::Queued),
                job(5, DownloadState::Queued),
            ];
        }
        let places = |m: &DownloadManager| -> Vec<(u64, Option<u32>)> {
            snapshot(&m.lock())
                .iter()
                .map(|d| (d.id, d.queue_position))
                .collect()
        };
        assert_eq!(
            places(&manager),
            [
                (1, None),
                (2, Some(1)),
                (3, None),
                (4, Some(2)),
                (5, Some(3))
            ]
        );
        manager.move_download(5, -1);
        assert_eq!(
            places(&manager),
            [
                (1, None),
                (2, Some(1)),
                (3, None),
                (5, Some(2)),
                (4, Some(3))
            ]
        );
        // A download that is not waiting cannot be moved.
        manager.move_download(1, 1);
        assert_eq!(places(&manager)[0], (1, None));
        let json = serde_json::to_value(&snapshot(&manager.lock())[1]).unwrap();
        assert_eq!(json["queuePosition"], 1);
        assert!(json.get("replace").is_none());
    }

    fn write(dir: &Path, rel: &str, bytes: &[u8]) {
        let path = dir.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, bytes).unwrap();
    }

    #[test]
    fn a_failed_swap_leaves_every_model_file_on_the_old_version() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), "o/r/a.gguf", b"old-a");
        write(dir.path(), "o/r/b.gguf", b"old-b");
        write(dir.path(), "o/r/a.gguf.part", b"new-a");
        // The second file's new version is missing, so its rename fails.
        let models = ModelsDir::existing(dir.path()).unwrap();
        let rels = vec!["o/r/a.gguf".to_owned(), "o/r/b.gguf".to_owned()];
        assert!(swap_files(&models, &rels).is_err());
        let read = |rel: &str| std::fs::read(dir.path().join(rel)).unwrap();
        assert_eq!(read("o/r/a.gguf"), b"old-a");
        assert_eq!(read("o/r/b.gguf"), b"old-b");
        assert_eq!(read("o/r/a.gguf.part"), b"new-a");
        assert!(!dir.path().join("o/r/a.gguf.old").exists());
    }

    #[test]
    fn a_swap_that_fails_midway_rolls_back_files_already_moved() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), "o/r/a.gguf", b"old-a");
        write(dir.path(), "o/r/b.gguf", b"old-b");
        write(dir.path(), "o/r/a.gguf.part", b"new-a");
        write(dir.path(), "o/r/b.gguf.part", b"new-b");
        let models = ModelsDir::existing(dir.path()).unwrap();
        let rels = vec!["o/r/a.gguf".to_owned(), "o/r/b.gguf".to_owned()];
        // A folder named like b's backup blocks moving b aside, after a moved.
        std::fs::create_dir_all(dir.path().join("o/r/b.gguf.old/x")).unwrap();
        assert!(swap_files(&models, &rels).is_err());
        let read = |rel: &str| std::fs::read(dir.path().join(rel)).unwrap();
        assert_eq!(read("o/r/a.gguf"), b"old-a");
        assert_eq!(read("o/r/b.gguf"), b"old-b");
        assert_eq!(read("o/r/a.gguf.part"), b"new-a");
    }

    #[test]
    fn a_good_swap_replaces_all_and_cleans_up_leftovers() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), "o/r/a.gguf", b"old-a");
        write(dir.path(), "o/r/a.gguf.old", b"stale");
        write(dir.path(), "o/r/a.gguf.part", b"new-a");
        write(dir.path(), "o/r/a.gguf.part.json", b"{}");
        // A crash once left only the old copy of b, as `.old`.
        write(dir.path(), "o/r/b.gguf.old", b"old-b");
        write(dir.path(), "o/r/b.gguf.part", b"new-b");
        let models = ModelsDir::existing(dir.path()).unwrap();
        let rels = vec!["o/r/a.gguf".to_owned(), "o/r/b.gguf".to_owned()];
        swap_files(&models, &rels).unwrap();
        let read = |rel: &str| std::fs::read(dir.path().join(rel)).unwrap();
        assert_eq!(read("o/r/a.gguf"), b"new-a");
        assert_eq!(read("o/r/b.gguf"), b"new-b");
        for gone in [
            "a.gguf.old",
            "b.gguf.old",
            "a.gguf.part",
            "a.gguf.part.json",
        ] {
            assert!(!dir.path().join("o/r").join(gone).exists(), "{gone}");
        }
    }

    #[test]
    fn an_update_note_remembers_what_it_replaces() {
        let dir = tempfile::tempdir().unwrap();
        let body = vec![4u8; 2_000];
        let (base, server) = serve(body.clone(), 1);
        let file = RepoFile {
            path: "a.gguf".into(),
            size: 2_000,
            sha256: sha(&body),
        };
        write(dir.path(), "org/repo/a.gguf", &vec![9u8; 2_000]);
        // The model is loaded, so the staged file stays beside the old one.
        let manager = manager(base).with_in_use(|_| true);
        assert!(run(&manager, dir.path(), &update_info(vec![file])).is_err());
        server.join().unwrap();
        let note = read_note(dir.path(), "org/repo/a.gguf.part").unwrap();
        assert_eq!(
            note.replace.as_deref(),
            Some("org/repo/m-00001-of-00002.gguf")
        );
        // A note with a nonsense id is refused.
        let bad = std::fs::read_to_string(dir.path().join("org/repo/a.gguf.part.json"))
            .unwrap()
            .replace("org/repo/m-00001-of-00002.gguf", "bad\\nid");
        std::fs::write(dir.path().join("org/repo/a.gguf.part.json"), bad).unwrap();
        assert!(read_note(dir.path(), "org/repo/a.gguf.part").is_err());
        // Old notes without the field still read.
        let old: PartNote = serde_json::from_str(r#"{"repo":"o/r","files":[]}"#).unwrap();
        assert_eq!(old.replace, None);
    }

    #[test]
    fn downloads_that_share_a_file_are_duplicates() {
        let dir = tempfile::tempdir().unwrap();
        let manager = DownloadManager::new();
        let f = |path: &str| RepoFile {
            path: path.into(),
            size: 1,
            sha256: "0".repeat(64),
        };
        manager
            .enqueue(
                dir.path().into(),
                "org/repo",
                "main",
                vec![f("m-00002-of-00002.gguf")],
                Some("org/repo/m-00001-of-00002.gguf".into()),
            )
            .unwrap();
        let both = manager.enqueue(
            dir.path().into(),
            "org/repo",
            "main",
            vec![f("m-00001-of-00002.gguf"), f("m-00002-of-00002.gguf")],
            None,
        );
        assert!(both.is_err());
    }
}
