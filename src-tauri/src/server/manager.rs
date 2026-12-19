//! One llama-server at a time: its status, its output and its lifetime.
//!
//! Status changes reach the webview at once; output lines are batched every
//! 100 ms. A bounded ring buffer keeps the latest lines so a reloaded window
//! can catch up, and so a chatty server cannot exhaust memory.

use super::process;
use crate::error::{AppError, AppResult};
use serde::Serialize;
use std::collections::VecDeque;
use std::ffi::OsString;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpListener, TcpStream};
use std::path::Path;
use std::process::Child;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::ipc::Channel;

const LOG_CAPACITY: usize = 10_000;
const MAX_LINE: usize = 2_000;
const SNAPSHOT_LINES: usize = 2_000;
const FLUSH_EVERY: Duration = Duration::from_millis(100);
const POLL_EVERY: Duration = Duration::from_millis(250);
const STOP_GRACE: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServedModel {
    pub id: String,
    pub name: String,
    pub host: IpAddr,
    pub port: u16,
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

impl ServerStatus {
    fn model(&self) -> Option<&ServedModel> {
        match self {
            Self::Stopped => None,
            Self::Starting { model, .. }
            | Self::Running { model, .. }
            | Self::Stopping { model }
            | Self::Crashed { model, .. } => Some(model),
        }
    }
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
    Status { status: ServerStatus },
    Logs { lines: Vec<LogLine> },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerSnapshot {
    pub status: ServerStatus,
    pub logs: Vec<LogLine>,
}

struct State {
    status: ServerStatus,
    child: Option<Child>,
    /// Bumped on every start, so threads of an earlier run stand down.
    generation: u64,
    logs: VecDeque<LogLine>,
    pending: Vec<LogLine>,
    next_seq: u64,
    last_error: Option<String>,
    subscribers: Vec<Channel<ServerEvent>>,
}

#[derive(Clone)]
pub struct ServerManager {
    state: Arc<Mutex<State>>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

impl Default for ServerManager {
    fn default() -> Self {
        Self::new()
    }
}

impl ServerManager {
    pub fn new() -> Self {
        let manager = Self {
            state: Arc::new(Mutex::new(State {
                status: ServerStatus::Stopped,
                child: None,
                generation: 0,
                logs: VecDeque::with_capacity(1024),
                pending: Vec::new(),
                next_seq: 0,
                last_error: None,
                subscribers: Vec::new(),
            })),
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

    fn lock(&self) -> MutexGuard<'_, State> {
        // A panic while holding the lock leaves plain data behind; keep going.
        self.state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Adds a listener and returns what it missed.
    pub fn connect(&self, channel: Channel<ServerEvent>) -> ServerSnapshot {
        let mut state = self.lock();
        state.subscribers.push(channel);
        let skip = state.logs.len().saturating_sub(SNAPSHOT_LINES);
        ServerSnapshot {
            status: state.status.clone(),
            logs: state.logs.iter().skip(skip).cloned().collect(),
        }
    }

    pub fn status(&self) -> ServerStatus {
        self.lock().status.clone()
    }

    /// The model being served or loaded, which must not be deleted.
    pub fn busy_model_id(&self) -> Option<String> {
        match &self.lock().status {
            ServerStatus::Starting { model, .. }
            | ServerStatus::Running { model, .. }
            | ServerStatus::Stopping { model } => Some(model.id.clone()),
            _ => None,
        }
    }

    /// Starts serving `model`, stopping a server that is already running.
    pub fn start(
        &self,
        binary: &Path,
        args: &[OsString],
        model: ServedModel,
    ) -> AppResult<ServerStatus> {
        self.stop_and_wait(STOP_GRACE);
        ensure_port_free(model.host, model.port)?;

        let mut child = process::spawn(binary, args)
            .map_err(|e| AppError::Server(format!("llama-server could not be started: {e}.")))?;
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let generation = {
            let mut state = self.lock();
            state.generation += 1;
            state.child = Some(child);
            state.last_error = None;
            let status = ServerStatus::Starting {
                model: model.clone(),
                since_ms: now_ms(),
            };
            push_line(
                &mut state,
                LogStream::Dockyard,
                format!("Starting {} on port {}", model.name, model.port),
            );
            set_status(&mut state, status.clone());
            state.generation
        };

        if let Some(out) = stdout {
            self.read_lines(out, LogStream::Out, generation);
        }
        if let Some(err) = stderr {
            self.read_lines(err, LogStream::Err, generation);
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
        loop {
            std::thread::sleep(POLL_EVERY);
            let starting = {
                let mut state = self.lock();
                if state.generation != generation {
                    return;
                }
                let exited = match state.child.as_mut() {
                    // A stop took the child; the stop reports the outcome.
                    None => return,
                    Some(child) => child.try_wait().ok().flatten(),
                };
                if let Some(exit) = exited {
                    state.child = None;
                    let message = match &state.last_error {
                        Some(line) => format!("llama-server stopped unexpectedly ({exit}): {line}"),
                        None => format!("llama-server stopped unexpectedly ({exit})."),
                    };
                    push_line(&mut state, LogStream::Dockyard, message.clone());
                    set_status(
                        &mut state,
                        ServerStatus::Crashed {
                            model: model.clone(),
                            message,
                        },
                    );
                    return;
                }
                matches!(state.status, ServerStatus::Starting { .. })
            };
            if starting && last_check.elapsed() >= Duration::from_millis(500) {
                last_check = Instant::now();
                if health_ok(model.host, model.port) {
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

    /// Stops the server without waiting for it: the status says Stopping
    /// at once and Stopped when the process is gone.
    pub fn stop(&self) -> ServerStatus {
        let taken = self.take_for_stop();
        if let Some((mut child, generation)) = taken {
            let manager = self.clone();
            std::thread::spawn(move || {
                process::stop(&mut child, STOP_GRACE);
                manager.finish_stop(generation);
            });
        }
        self.status()
    }

    /// Stops the server and waits, for a restart or for quitting.
    pub fn stop_and_wait(&self, grace: Duration) {
        if let Some((mut child, generation)) = self.take_for_stop() {
            process::stop(&mut child, grace);
            self.finish_stop(generation);
        }
    }

    fn take_for_stop(&self) -> Option<(Child, u64)> {
        let mut state = self.lock();
        let child = state.child.take()?;
        if let Some(model) = state.status.model().cloned() {
            push_line(&mut state, LogStream::Dockyard, "Stopping".into());
            set_status(&mut state, ServerStatus::Stopping { model });
        }
        Some((child, state.generation))
    }

    fn finish_stop(&self, generation: u64) {
        let mut state = self.lock();
        if state.generation == generation && matches!(state.status, ServerStatus::Stopping { .. }) {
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

fn set_status(state: &mut State, status: ServerStatus) {
    state.status = status.clone();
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
        .retain(|channel| channel.send(event.clone()).is_ok());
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
/// the model has loaded.
pub fn health_ok(host: IpAddr, port: u16) -> bool {
    let addr = local_addr(host, port);
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(300)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    let request = format!("GET /health HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n\r\n");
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
        assert!(!health_ok(localhost, port));
        assert!(health_ok(localhost, port));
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
        let manager = ServerManager::new();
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
            id: "m.gguf".into(),
            name: "m".into(),
            host: IpAddr::V4(Ipv4Addr::LOCALHOST),
            port: free_port(),
        };
        manager.start(&binary, &args, model).unwrap();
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
        let manager = ServerManager::new();
        let (binary, args): (std::path::PathBuf, Vec<OsString>) = if cfg!(windows) {
            (
                "C:\\Windows\\System32\\ping.exe".into(),
                vec!["-n".into(), "60".into(), "127.0.0.1".into()],
            )
        } else {
            ("/bin/sleep".into(), vec!["60".into()])
        };
        let model = ServedModel {
            id: "m.gguf".into(),
            name: "m".into(),
            host: IpAddr::V4(Ipv4Addr::LOCALHOST),
            port: free_port(),
        };
        manager.start(&binary, &args, model).unwrap();
        assert_eq!(manager.busy_model_id().as_deref(), Some("m.gguf"));
        manager.stop_and_wait(Duration::from_secs(5));
        assert_eq!(manager.status(), ServerStatus::Stopped);
        assert_eq!(manager.busy_model_id(), None);
    }

    fn free_port() -> u16 {
        TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port()
    }
}
