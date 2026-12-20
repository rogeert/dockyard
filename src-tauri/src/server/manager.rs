//! One llama-server at a time: its status, its output and its lifetime. In
//! router mode that one process serves every installed model, and the models
//! it has loaded are followed too.
//!
//! Status changes reach the webview at once; output lines are batched every
//! 100 ms. A bounded ring buffer keeps the latest lines so a reloaded window
//! can catch up, and so a chatty server cannot exhaust memory.

use super::process::{self, Spawner};
use super::router::{self, RouterEntry, RouterModel};
use crate::error::{AppError, AppResult};
use crate::usage::UsageStore;
use serde::Serialize;
use std::collections::VecDeque;
use std::ffi::OsString;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::ipc::Channel;

const LOG_CAPACITY: usize = 10_000;
const MAX_LINE: usize = 2_000;
const SNAPSHOT_LINES: usize = 2_000;
const FLUSH_EVERY: Duration = Duration::from_millis(100);
const POLL_EVERY: Duration = Duration::from_millis(250);
const STOP_GRACE: Duration = Duration::from_secs(5);
const MODELS_EVERY: Duration = Duration::from_secs(1);

/// What a running server offers: one model, or every installed model.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "mode", rename_all = "camelCase")]
pub enum Serving {
    Single { id: String, name: String },
    Router,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServedModel {
    #[serde(flatten)]
    pub serving: Serving,
    pub host: IpAddr,
    pub port: u16,
}

impl ServedModel {
    /// How logs and the tray name what is served.
    pub fn label(&self) -> &str {
        match &self.serving {
            Serving::Single { name, .. } => name,
            Serving::Router => "all models",
        }
    }

    fn is_router(&self) -> bool {
        matches!(self.serving, Serving::Router)
    }
}

/// What the tray shows: the status and, in router mode, the loaded models.
#[derive(Debug, Clone)]
pub struct TrayInfo {
    pub status: ServerStatus,
    pub loaded: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum ServerStatus {
    Stopped,
    #[serde(rename_all = "camelCase")]
    Starting {
        model: ServedModel,
        since_ms: u64,
    },
    #[serde(rename_all = "camelCase")]
    Running {
        model: ServedModel,
        since_ms: u64,
        ready_ms: u64,
    },
    #[serde(rename_all = "camelCase")]
    Stopping {
        model: ServedModel,
    },
    #[serde(rename_all = "camelCase")]
    Crashed {
        model: ServedModel,
        message: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LogStream {
    Out,
    Err,
    /// Lines Dockyard adds itself, such as "Starting…".
    Dockyard,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogLine {
    pub seq: u64,
    pub at_ms: u64,
    pub stream: LogStream,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ServerEvent {
    Status {
        status: ServerStatus,
    },
    Logs {
        lines: Vec<LogLine>,
    },
    /// Router mode: every model and whether it is loaded.
    Models {
        models: Vec<RouterModel>,
    },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerSnapshot {
    pub status: ServerStatus,
    pub logs: Vec<LogLine>,
    pub models: Vec<RouterModel>,
}

type ChildRef = Arc<Mutex<Child>>;

struct State {
    status: ServerStatus,
    /// The running or stopping process. Stops lock the child itself, not
    /// this state, so status and output keep flowing while it shuts down.
    child: Option<ChildRef>,
    /// Bumped on every start, so threads of an earlier run stand down.
    generation: u64,
    /// Bumped on every Stop, so a start still in progress gives up.
    stop_epoch: u64,
    logs: VecDeque<LogLine>,
    pending: Vec<LogLine>,
    next_seq: u64,
    last_error: Option<String>,
    /// One channel per window, replaced when that window reconnects.
    subscribers: Vec<(String, Channel<ServerEvent>)>,
    /// Status changes for the tray. A channel, so nothing waits on the tray
    /// while this state is locked.
    status_listener: Option<std::sync::mpsc::Sender<TrayInfo>>,
    /// Router mode: the models in its preset, and what it reports of them.
    router_entries: Vec<RouterEntry>,
    router_models: Vec<RouterModel>,
    /// The key the running server was started with, which Dockyard's own
    /// requests to it must send. Never logged or sent to the webview.
    api_key: Option<String>,
}

/// The id of the running child, readable without any lock, so a panic can
/// kill it even while another thread holds the state.
static CURRENT_PID: AtomicU32 = AtomicU32::new(0);

#[derive(Clone)]
pub struct ServerManager {
    state: Arc<Mutex<State>>,
    spawner: Spawner,
    /// Where the running child's id is remembered, to clear a leftover
    /// after a crash on systems that cannot tie it to Dockyard.
    pid_file: Option<PathBuf>,
    /// Records which models are in use, for the Models list.
    usage: Option<UsageStore>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

fn lock_child(child: &ChildRef) -> MutexGuard<'_, Child> {
    child
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl ServerManager {
    pub fn new(pid_file: Option<PathBuf>) -> Self {
        let manager = Self {
            state: Arc::new(Mutex::new(State {
                status: ServerStatus::Stopped,
                child: None,
                generation: 0,
                stop_epoch: 0,
                logs: VecDeque::with_capacity(1024),
                pending: Vec::new(),
                next_seq: 0,
                last_error: None,
                subscribers: Vec::new(),
                status_listener: None,
                router_entries: Vec::new(),
                router_models: Vec::new(),
                api_key: None,
            })),
            spawner: Spawner::new(),
            pid_file,
            usage: None,
        };
        let flusher = manager.clone();
        std::thread::spawn(move || {
            loop {
                std::thread::sleep(FLUSH_EVERY);
                let mut state = flusher.lock();
                if !state.pending.is_empty() {
                    let lines = std::mem::take(&mut state.pending);
                    broadcast(&mut state, ServerEvent::Logs { lines });
                }
            }
        });
        manager
    }

    pub fn with_usage(mut self, usage: UsageStore) -> Self {
        self.usage = Some(usage);
        self
    }

    /// The key the running server requires, for Dockyard's own requests.
    pub fn api_key(&self) -> Option<String> {
        self.lock().api_key.clone()
    }

    fn touch(&self, id: &str) {
        if let Some(usage) = &self.usage {
            usage.touch(id);
        }
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        // A panic while holding the lock leaves plain data behind; keep going.
        self.state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Kills a llama-server left running by an earlier Dockyard that crashed,
    /// if the remembered process still runs `binary`.
    pub fn clear_leftover(&self, binary: &Path) {
        let Some(file) = &self.pid_file else { return };
        let Some(pid) = std::fs::read_to_string(file)
            .ok()
            .and_then(|text| text.trim().parse::<u32>().ok())
        else {
            return;
        };
        let same = |a: &Path, b: &Path| match (std::fs::canonicalize(a), std::fs::canonicalize(b)) {
            (Ok(a), Ok(b)) => a == b,
            _ => false,
        };
        if process::exe_of(pid).is_some_and(|exe| same(&exe, binary)) {
            process::kill_pid(pid);
        }
        let _ = std::fs::remove_file(file);
    }

    /// Sends every status change, starting with the current one.
    pub fn listen_status(&self, listener: std::sync::mpsc::Sender<TrayInfo>) {
        let mut state = self.lock();
        let _ = listener.send(tray_info(&state));
        state.status_listener = Some(listener);
    }

    /// The running llama-server's process id, readable without a lock.
    pub fn running_pid() -> Option<u32> {
        match CURRENT_PID.load(Ordering::SeqCst) {
            0 => None,
            pid => Some(pid),
        }
    }

    /// Kills the child from a panic hook: no locks, no waiting.
    pub fn emergency_kill(&self) {
        let pid = CURRENT_PID.swap(0, Ordering::SeqCst);
        if pid != 0 {
            process::kill_pid(pid);
        }
    }

    fn remember_pid(&self, pid: u32) {
        CURRENT_PID.store(pid, Ordering::SeqCst);
        if let Some(file) = &self.pid_file {
            let _ = std::fs::write(file, pid.to_string());
        }
    }

    fn forget_pid(&self) {
        CURRENT_PID.store(0, Ordering::SeqCst);
        if let Some(file) = &self.pid_file {
            let _ = std::fs::remove_file(file);
        }
    }

    /// Adds a window's channel, replacing the one it had before a reload,
    /// and returns what it missed.
    pub fn connect(&self, window: &str, channel: Channel<ServerEvent>) -> ServerSnapshot {
        let mut state = self.lock();
        state.subscribers.retain(|(label, _)| label != window);
        state.subscribers.push((window.to_owned(), channel));
        let skip = state.logs.len().saturating_sub(SNAPSHOT_LINES);
        ServerSnapshot {
            status: state.status.clone(),
            logs: state.logs.iter().skip(skip).cloned().collect(),
            models: state.router_models.clone(),
        }
    }

    /// Every kept output line as plain text, oldest first, for saving.
    pub fn log_text(&self) -> String {
        let state = self.lock();
        let mut text = String::new();
        for line in &state.logs {
            let stream = match line.stream {
                LogStream::Out => "out",
                LogStream::Err => "err",
                LogStream::Dockyard => "dockyard",
            };
            text.push_str(&format!("{} {stream} {}\n", line.at_ms, line.text));
        }
        text
    }

    pub fn status(&self) -> ServerStatus {
        self.lock().status.clone()
    }

    /// Whether a server process is starting, running or stopping.
    pub fn is_active(&self) -> bool {
        matches!(
            self.lock().status,
            ServerStatus::Starting { .. }
                | ServerStatus::Running { .. }
                | ServerStatus::Stopping { .. }
        )
    }

    /// Whether the model is served, loading, loaded or asleep, so must not
    /// be deleted. In router mode, an unloaded or failed model is free.
    pub fn is_using(&self, id: &str) -> bool {
        let state = self.lock();
        let model = match &state.status {
            ServerStatus::Starting { model, .. }
            | ServerStatus::Running { model, .. }
            | ServerStatus::Stopping { model } => model,
            _ => return false,
        };
        match &model.serving {
            Serving::Single { id: served, .. } => served == id,
            Serving::Router => state
                .router_models
                .iter()
                .any(|m| m.id == id && m.state.holds_memory()),
        }
    }

    /// Whether the server serves every model (starting or running), so a
    /// model it might load cannot be judged from the last poll alone.
    pub fn is_router_active(&self) -> bool {
        matches!(
            &self.lock().status,
            ServerStatus::Starting { model, .. } | ServerStatus::Running { model, .. }
                if model.is_router()
        )
    }

    /// The running router's address and its models, for load and unload.
    pub fn router(&self) -> Option<(SocketAddr, Vec<RouterEntry>)> {
        let state = self.lock();
        match &state.status {
            ServerStatus::Running { model, .. } if model.is_router() => Some((
                local_addr(model.host, model.port),
                state.router_entries.clone(),
            )),
            _ => None,
        }
    }

    /// Where a local client reaches the running server (never 0.0.0.0).
    pub fn endpoint(&self) -> Option<SocketAddr> {
        match &self.lock().status {
            ServerStatus::Running { model, .. } => Some(local_addr(model.host, model.port)),
            _ => None,
        }
    }

    /// The router's address and run, while it starts or runs, for keeping
    /// its list of models in step with the folder.
    pub fn router_run(&self) -> Option<(SocketAddr, u64)> {
        let state = self.lock();
        match &state.status {
            ServerStatus::Starting { model, .. } | ServerStatus::Running { model, .. }
                if model.is_router() =>
            {
                Some((local_addr(model.host, model.port), state.generation))
            }
            _ => None,
        }
    }

    /// The router's preset changed: remember the new list of models, unless
    /// the server has restarted since the change began.
    pub fn set_router_entries(&self, generation: u64, entries: Vec<RouterEntry>) -> bool {
        let mut state = self.lock();
        if state.generation != generation {
            return false;
        }
        state.router_entries = entries;
        true
    }

    /// Adds a line of Dockyard's own to the server output.
    pub fn note(&self, text: String) {
        push_line(&mut self.lock(), LogStream::Dockyard, text);
    }

    /// Starts serving `model`, stopping a server that is already running. A
    /// Stop pressed while this runs wins: nothing is left running.
    /// `api_key` is the key the arguments make the server require, if any.
    pub fn start(
        &self,
        binary: &Path,
        args: &[OsString],
        env: &[(OsString, OsString)],
        model: ServedModel,
        router_entries: Vec<RouterEntry>,
        api_key: Option<String>,
    ) -> AppResult<ServerStatus> {
        let epoch = self.lock().stop_epoch;
        self.stop_and_wait(STOP_GRACE);
        if self.lock().stop_epoch != epoch {
            return Ok(self.status());
        }
        ensure_port_free(model.host, model.port)?;

        let mut child = self
            .spawner
            .spawn_with_env(binary, args, env)
            .map_err(|e| AppError::Server(format!("llama-server could not be started: {e}.")))?;
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let pid = child.id();

        let generation = {
            let mut state = self.lock();
            if state.stop_epoch != epoch {
                drop(state);
                process::stop(&mut child, Duration::ZERO);
                return Ok(self.status());
            }
            state.generation += 1;
            state.child = Some(Arc::new(Mutex::new(child)));
            state.router_entries = router_entries;
            state.api_key = api_key;
            state.last_error = None;
            self.remember_pid(pid);
            push_line(
                &mut state,
                LogStream::Dockyard,
                format!("Starting {} on port {}", model.label(), model.port),
            );
            set_status(
                &mut state,
                ServerStatus::Starting {
                    model: model.clone(),
                    since_ms: now_ms(),
                },
            );
            state.generation
        };

        if let Some(out) = stdout {
            self.read_lines(out, LogStream::Out, generation);
        }
        if let Some(err) = stderr {
            self.read_lines(err, LogStream::Err, generation);
        }
        if let Serving::Single { id, .. } = &model.serving {
            self.touch(id);
        }
        let watcher = self.clone();
        std::thread::spawn(move || watcher.watch(generation, model));
        Ok(self.status())
    }

    fn read_lines<R: Read + Send + 'static>(&self, stream: R, kind: LogStream, generation: u64) {
        let manager = self.clone();
        std::thread::spawn(move || {
            let mut reader = BufReader::new(stream);
            let mut buf = Vec::new();
            loop {
                buf.clear();
                match reader.read_until(b'\n', &mut buf) {
                    Ok(0) | Err(_) => return,
                    Ok(_) => {
                        let text = clean_line(&buf);
                        if text.is_empty() {
                            continue;
                        }
                        let mut state = manager.lock();
                        if state.generation != generation {
                            return;
                        }
                        let lower = text.to_lowercase();
                        if lower.contains("error") || lower.contains("failed") {
                            state.last_error = Some(text.clone());
                        }
                        push_line(&mut state, kind, text);
                    }
                }
            }
        });
    }

    /// Follows one run: marks it running once /health answers, and notices
    /// when the process exits on its own.
    fn watch(&self, generation: u64, model: ServedModel) {
        let mut last_check = Instant::now();
        let mut last_models = Instant::now();
        let key = self.lock().api_key.clone();
        let client = model
            .is_router()
            .then(|| {
                reqwest::blocking::Client::builder()
                    .timeout(Duration::from_secs(2))
                    .no_proxy()
                    .build()
                    .ok()
            })
            .flatten();
        loop {
            std::thread::sleep(POLL_EVERY);
            let starting = {
                let mut state = self.lock();
                if state.generation != generation {
                    return;
                }
                if matches!(state.status, ServerStatus::Stopping { .. }) {
                    // A stop is under way; it reports the outcome.
                    return;
                }
                let Some(child) = state.child.clone() else {
                    return;
                };
                // A stop holds the child while it works; look again later.
                let exited = match child.try_lock() {
                    Ok(mut child) => child.try_wait().ok().flatten(),
                    Err(_) => None,
                };
                if let Some(exit) = exited {
                    state.child = None;
                    self.forget_pid();
                    let message = match &state.last_error {
                        Some(line) => format!("llama-server stopped unexpectedly ({exit}): {line}"),
                        None => format!("llama-server stopped unexpectedly ({exit})."),
                    };
                    push_line(&mut state, LogStream::Dockyard, message.clone());
                    set_router_models(&mut state, Vec::new());
                    set_status(
                        &mut state,
                        ServerStatus::Crashed {
                            model: model.clone(),
                            message,
                        },
                    );
                    return;
                }
                if matches!(state.status, ServerStatus::Starting { .. }) {
                    true
                } else {
                    drop(state);
                    // A model served alone counts as used while it runs.
                    if let Serving::Single { id, .. } = &model.serving {
                        self.touch(id);
                    }
                    if let Some(client) = &client
                        && last_models.elapsed() >= MODELS_EVERY
                    {
                        last_models = Instant::now();
                        self.poll_router(client, key.as_deref(), generation, &model);
                    }
                    false
                }
            };
            if starting && last_check.elapsed() >= Duration::from_millis(500) {
                last_check = Instant::now();
                if health_ok(model.host, model.port, key.as_deref()) {
                    let mut state = self.lock();
                    if state.generation == generation
                        && let ServerStatus::Starting { since_ms, .. } = state.status
                    {
                        push_line(
                            &mut state,
                            LogStream::Dockyard,
                            format!("Ready at http://{}/v1", local_addr(model.host, model.port)),
                        );
                        set_status(
                            &mut state,
                            ServerStatus::Running {
                                model: model.clone(),
                                since_ms,
                                ready_ms: now_ms(),
                            },
                        );
                    }
                }
            }
        }
    }

    /// Asks the router which models it has loaded, and tells the windows
    /// when that changed.
    fn poll_router(
        &self,
        client: &reqwest::blocking::Client,
        key: Option<&str>,
        generation: u64,
        model: &ServedModel,
    ) {
        let url = format!("http://{}/models", local_addr(model.host, model.port));
        let mut request = client.get(url);
        if let Some(key) = key {
            request = request.bearer_auth(key);
        }
        let Some(body) = request
            .send()
            .ok()
            .and_then(|r| r.json::<serde_json::Value>().ok())
        else {
            return;
        };
        let mut state = self.lock();
        // A reply that arrives after Stop must not bring the list back.
        if state.generation != generation || !matches!(state.status, ServerStatus::Running { .. }) {
            return;
        }
        let models = router::parse_models(&body, &state.router_entries);
        // A model loaded in memory counts as used; one that sleeps does not.
        let loaded: Vec<String> = models
            .iter()
            .filter(|m| m.state == router::LoadState::Loaded)
            .map(|m| m.id.clone())
            .collect();
        if models != state.router_models {
            set_router_models(&mut state, models);
        }
        drop(state);
        for id in loaded {
            self.touch(&id);
        }
    }

    /// Stops the server without waiting for it: the status says Stopping
    /// at once and Stopped when the process is gone. Also cancels a start
    /// that has not spawned yet.
    pub fn stop(&self) -> ServerStatus {
        let taken = {
            let mut state = self.lock();
            state.stop_epoch += 1;
            self.begin_stop(&mut state)
        };
        if let Some((child, generation)) = taken {
            let manager = self.clone();
            std::thread::spawn(move || {
                process::stop(&mut lock_child(&child), STOP_GRACE);
                manager.finish_stop(generation);
            });
        }
        self.status()
    }

    /// Stops the server and waits until it is gone, including a stop that
    /// another thread already began: for a restart, or for quitting.
    pub fn stop_and_wait(&self, grace: Duration) {
        let taken = {
            let mut state = self.lock();
            self.begin_stop(&mut state)
        };
        if let Some((child, generation)) = taken {
            process::stop(&mut lock_child(&child), grace);
            self.finish_stop(generation);
        }
    }

    fn begin_stop(&self, state: &mut State) -> Option<(ChildRef, u64)> {
        let child = state.child.clone()?;
        if let ServerStatus::Starting { model, .. } | ServerStatus::Running { model, .. } =
            &state.status
        {
            let model = model.clone();
            push_line(state, LogStream::Dockyard, "Stopping".into());
            set_status(state, ServerStatus::Stopping { model });
        }
        Some((child, state.generation))
    }

    fn finish_stop(&self, generation: u64) {
        let mut state = self.lock();
        if state.generation != generation || state.child.is_none() {
            return;
        }
        state.child = None;
        self.forget_pid();
        set_router_models(&mut state, Vec::new());
        if matches!(state.status, ServerStatus::Stopping { .. }) {
            push_line(
                &mut state,
                LogStream::Dockyard,
                "Stopped; memory released".into(),
            );
            set_status(&mut state, ServerStatus::Stopped);
        }
    }
}

fn push_line(state: &mut State, stream: LogStream, text: String) {
    let line = LogLine {
        seq: state.next_seq,
        at_ms: now_ms(),
        stream,
        text,
    };
    state.next_seq += 1;
    if state.logs.len() == LOG_CAPACITY {
        state.logs.pop_front();
    }
    state.logs.push_back(line.clone());
    // If nobody is listening, the ring buffer is enough.
    if !state.subscribers.is_empty() {
        state.pending.push(line);
        if state.pending.len() > LOG_CAPACITY {
            let excess = state.pending.len() - LOG_CAPACITY;
            state.pending.drain(..excess);
        }
    }
}

fn tray_info(state: &State) -> TrayInfo {
    TrayInfo {
        status: state.status.clone(),
        loaded: state
            .router_models
            .iter()
            .filter(|m| m.state.holds_memory())
            .map(|m| m.alias.clone())
            .collect(),
    }
}

fn set_router_models(state: &mut State, models: Vec<RouterModel>) {
    if state.router_models == models {
        return;
    }
    state.router_models = models.clone();
    if let Some(listener) = &state.status_listener {
        let _ = listener.send(tray_info(state));
    }
    broadcast(state, ServerEvent::Models { models });
}

fn set_status(state: &mut State, status: ServerStatus) {
    state.status = status.clone();
    if let Some(listener) = &state.status_listener {
        let _ = listener.send(tray_info(state));
    }
    // Lines written before the change should arrive first.
    if !state.pending.is_empty() {
        let lines = std::mem::take(&mut state.pending);
        broadcast(state, ServerEvent::Logs { lines });
    }
    broadcast(state, ServerEvent::Status { status });
}

/// Sends to every listener, dropping ones whose window has gone.
fn broadcast(state: &mut State, event: ServerEvent) {
    state
        .subscribers
        .retain(|(_, channel)| channel.send(event.clone()).is_ok());
}

/// Turns raw output into a printable line: no colour codes, no control
/// characters, bounded length.
pub fn clean_line(raw: &[u8]) -> String {
    let text = String::from_utf8_lossy(raw);
    let mut out = String::with_capacity(text.len().min(MAX_LINE));
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            // Skip an escape sequence such as "\x1b[31m".
            if chars.peek() == Some(&'[') {
                chars.next();
                for next in chars.by_ref() {
                    if next.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
            continue;
        }
        if c == '\t' {
            out.push(' ');
        } else if !c.is_control() {
            out.push(c);
        }
        if out.len() >= MAX_LINE {
            out.push('…');
            break;
        }
    }
    out.trim_end().to_owned()
}

/// Where a local client reaches a server listening on `host`.
fn local_addr(host: IpAddr, port: u16) -> SocketAddr {
    let ip = match host {
        IpAddr::V4(v4) if v4.is_unspecified() => IpAddr::V4(Ipv4Addr::LOCALHOST),
        IpAddr::V6(v6) if v6.is_unspecified() => IpAddr::V6(Ipv6Addr::LOCALHOST),
        other => other,
    };
    SocketAddr::new(ip, port)
}

fn ensure_port_free(host: IpAddr, port: u16) -> AppResult<()> {
    TcpListener::bind((host, port)).map(drop).map_err(|_| {
        AppError::Server(format!(
            "Port {port} is already in use by another program. Choose another port in Settings."
        ))
    })
}

/// True once llama-server answers /health with 200, which it does only after
/// the model has loaded. Sends the key when the server requires one.
pub fn health_ok(host: IpAddr, port: u16, key: Option<&str>) -> bool {
    let addr = local_addr(host, port);
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(300)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    let auth = key.map_or_else(String::new, |k| format!("Authorization: Bearer {k}\r\n"));
    let request =
        format!("GET /health HTTP/1.1\r\nHost: {addr}\r\n{auth}Connection: close\r\n\r\n");
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    let mut head = [0u8; 16];
    let Ok(n) = stream.read(&mut head) else {
        return false;
    };
    let head = &head[..n];
    head.starts_with(b"HTTP/1.1 200") || head.starts_with(b"HTTP/1.0 200")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_colour_codes_and_control_characters() {
        assert_eq!(clean_line(b"\x1b[31merror\x1b[0m: bad\r\n"), "error: bad");
        assert_eq!(clean_line(b"a\tb\x07c"), "a bc");
        let long = vec![b'x'; 5000];
        assert!(clean_line(&long).chars().count() <= MAX_LINE + 1);
    }

    #[test]
    fn health_needs_a_200() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            for reply in ["HTTP/1.1 503 Loading\r\n\r\n", "HTTP/1.1 200 OK\r\n\r\n"] {
                let (mut socket, _) = listener.accept().unwrap();
                let mut buf = [0u8; 256];
                let _ = socket.read(&mut buf);
                socket.write_all(reply.as_bytes()).unwrap();
            }
        });
        let localhost = IpAddr::V4(Ipv4Addr::LOCALHOST);
        assert!(!health_ok(localhost, port, None));
        assert!(health_ok(localhost, port, None));
        server.join().unwrap();
    }

    #[test]
    fn reports_a_busy_port() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        assert!(ensure_port_free(IpAddr::V4(Ipv4Addr::LOCALHOST), port).is_err());
    }

    #[test]
    fn an_exit_on_its_own_is_reported_as_a_crash() {
        let manager = ServerManager::new(None);
        let (binary, args): (std::path::PathBuf, Vec<OsString>) = if cfg!(windows) {
            (
                "C:\\Windows\\System32\\cmd.exe".into(),
                vec!["/C".into(), "echo boom error && exit 3".into()],
            )
        } else {
            (
                "/bin/sh".into(),
                vec!["-c".into(), "echo boom error; exit 3".into()],
            )
        };
        let model = ServedModel {
            serving: Serving::Single {
                id: "m.gguf".into(),
                name: "m".into(),
            },
            host: IpAddr::V4(Ipv4Addr::LOCALHOST),
            port: free_port(),
        };
        manager
            .start(&binary, &args, &[], model, Vec::new(), None)
            .unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        while Instant::now() < deadline {
            if let ServerStatus::Crashed { message, .. } = manager.status() {
                assert!(message.contains("boom error"), "{message}");
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        panic!("no crash reported: {:?}", manager.status());
    }

    #[test]
    fn stop_ends_in_stopped() {
        let manager = ServerManager::new(None);
        let (binary, args): (std::path::PathBuf, Vec<OsString>) = if cfg!(windows) {
            (
                "C:\\Windows\\System32\\ping.exe".into(),
                vec!["-n".into(), "60".into(), "127.0.0.1".into()],
            )
        } else {
            ("/bin/sleep".into(), vec!["60".into()])
        };
        let model = ServedModel {
            serving: Serving::Single {
                id: "m.gguf".into(),
                name: "m".into(),
            },
            host: IpAddr::V4(Ipv4Addr::LOCALHOST),
            port: free_port(),
        };
        manager
            .start(&binary, &args, &[], model, Vec::new(), None)
            .unwrap();
        assert!(manager.is_using("m.gguf"));
        assert!(!manager.is_using("other.gguf"));
        manager.stop_and_wait(Duration::from_secs(5));
        assert_eq!(manager.status(), ServerStatus::Stopped);
        assert!(!manager.is_using("m.gguf"));
    }

    fn free_port() -> u16 {
        TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port()
    }
}

#[cfg(test)]
mod lifecycle_tests {
    use super::*;

    fn sleeper() -> (PathBuf, Vec<OsString>) {
        if cfg!(windows) {
            (
                "C:\\Windows\\System32\\ping.exe".into(),
                vec!["-n".into(), "60".into(), "127.0.0.1".into()],
            )
        } else {
            ("/bin/sleep".into(), vec!["60".into()])
        }
    }

    fn model() -> ServedModel {
        ServedModel {
            serving: Serving::Single {
                id: "m.gguf".into(),
                name: "m".into(),
            },
            host: IpAddr::V4(Ipv4Addr::LOCALHOST),
            port: TcpListener::bind("127.0.0.1:0")
                .unwrap()
                .local_addr()
                .unwrap()
                .port(),
        }
    }

    #[test]
    fn a_stop_then_start_waits_for_the_first_process() {
        let manager = ServerManager::new(None);
        let (binary, args) = sleeper();
        manager
            .start(&binary, &args, &[], model(), Vec::new(), None)
            .unwrap();
        manager.stop();
        // Start right away, while the first one may still be stopping.
        manager
            .start(&binary, &args, &[], model(), Vec::new(), None)
            .unwrap();
        assert!(matches!(manager.status(), ServerStatus::Starting { .. }));
        manager.stop_and_wait(Duration::from_secs(5));
        assert_eq!(manager.status(), ServerStatus::Stopped);
    }

    #[test]
    fn remembers_and_forgets_the_process_id() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("server.pid");
        let manager = ServerManager::new(Some(file.clone()));
        let (binary, args) = sleeper();
        manager
            .start(&binary, &args, &[], model(), Vec::new(), None)
            .unwrap();
        assert!(file.exists());
        manager.stop_and_wait(Duration::from_secs(5));
        assert!(!file.exists());
    }

    #[test]
    fn clears_a_leftover_only_when_it_runs_the_same_binary() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("server.pid");
        let (binary, args) = sleeper();
        let mut leftover = Spawner::new().spawn(&binary, &args).unwrap();
        std::fs::write(&file, leftover.id().to_string()).unwrap();

        let manager = ServerManager::new(Some(file.clone()));
        manager.clear_leftover(Path::new("C:/not/llama-server.exe"));
        assert!(
            leftover.try_wait().unwrap().is_none(),
            "killed the wrong process"
        );

        std::fs::write(&file, leftover.id().to_string()).unwrap();
        manager.clear_leftover(&binary);
        let deadline = Instant::now() + Duration::from_secs(5);
        while leftover.try_wait().unwrap().is_none() {
            assert!(Instant::now() < deadline, "leftover still running");
            std::thread::sleep(Duration::from_millis(50));
        }
    }
}

#[cfg(test)]
mod serialize_tests {
    use super::*;

    #[test]
    fn router_status_serializes_flat() {
        let status = ServerStatus::Starting {
            model: ServedModel {
                serving: Serving::Router,
                host: IpAddr::V4(Ipv4Addr::LOCALHOST),
                port: 8080,
            },
            since_ms: 1,
        };
        let text = serde_json::to_string(&status).unwrap();
        assert_eq!(
            text,
            r#"{"state":"starting","model":{"mode":"router","host":"127.0.0.1","port":8080},"sinceMs":1}"#
        );
    }

    #[test]
    fn health_sends_the_key_when_there_is_one() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            let mut buf = [0u8; 512];
            let n = socket.read(&mut buf).unwrap();
            socket.write_all(b"HTTP/1.1 200 OK\r\n\r\n").unwrap();
            String::from_utf8_lossy(&buf[..n]).to_string()
        });
        let localhost = IpAddr::from([127, 0, 0, 1]);
        assert!(health_ok(localhost, port, Some("dk-secret")));
        let request = server.join().unwrap();
        assert!(
            request.contains("Authorization: Bearer dk-secret\r\n"),
            "{request}"
        );
    }
}
