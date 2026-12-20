//! The Playground: one streamed chat reply from the running llama-server.
//! Nothing is stored; the webview keeps the conversation in memory.

use crate::error::{AppError, AppResult};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const MAX_MESSAGES: usize = 200;
const MAX_CONTENT_BYTES: usize = 1_000_000;
/// About 30 channel messages a second.
const FLUSH_EVERY: Duration = Duration::from_millis(33);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    System,
    User,
    Assistant,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ChatMessage {
    pub role: Role,
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PlaygroundEvent {
    Reasoning {
        text: String,
    },
    Delta {
        text: String,
    },
    #[serde(rename_all = "camelCase")]
    Done {
        prompt_tokens: u64,
        generated_tokens: u64,
        tokens_per_second: f64,
        duration_ms: u64,
    },
    Error {
        message: String,
    },
}

pub type Emit = Box<dyn Fn(PlaygroundEvent) + Send + Sync>;

/// Checks the input and builds the JSON body for `/v1/chat/completions`.
pub fn build_request(
    model: Option<&str>,
    messages: &[ChatMessage],
    temperature: Option<f32>,
) -> AppResult<Value> {
    if messages.is_empty() {
        return Err(AppError::InvalidInput("Write a message first.".into()));
    }
    if messages.len() > MAX_MESSAGES {
        return Err(AppError::InvalidInput(
            "This conversation is too long. Start a new one.".into(),
        ));
    }
    let total: usize = messages.iter().map(|m| m.content.len()).sum();
    if total > MAX_CONTENT_BYTES {
        return Err(AppError::InvalidInput(
            "This conversation is too large to send. Start a new one.".into(),
        ));
    }
    if let Some(t) = temperature
        && !(0.0..=2.0).contains(&t)
    {
        return Err(AppError::InvalidInput(
            "Temperature must be between 0 and 2.".into(),
        ));
    }
    let mut body = json!({ "messages": messages, "stream": true });
    if let Some(model) = model.filter(|m| !m.is_empty()) {
        body["model"] = json!(model);
    }
    if let Some(t) = temperature {
        body["temperature"] = json!(t);
    }
    Ok(body)
}

#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Stats {
    pub prompt_tokens: u64,
    pub generated_tokens: u64,
    pub tokens_per_second: f64,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub enum SseItem {
    Reasoning(String),
    Delta(String),
    Stats(Stats),
    Error(String),
    Done,
}

/// Turns the response bytes into items. Bytes are buffered, so a line or a
/// multi-byte character split across chunks is still read whole.
#[derive(Default)]
pub struct SseParser {
    buf: Vec<u8>,
}

impl SseParser {
    pub fn feed(&mut self, bytes: &[u8]) -> Vec<SseItem> {
        self.buf.extend_from_slice(bytes);
        let mut items = Vec::new();
        while let Some(end) = self.buf.iter().position(|&b| b == b'\n') {
            let line: Vec<u8> = self.buf.drain(..=end).collect();
            parse_line(&String::from_utf8_lossy(&line), &mut items);
        }
        items
    }
}

fn parse_line(line: &str, items: &mut Vec<SseItem>) {
    let Some(data) = line.trim().strip_prefix("data:") else {
        return;
    };
    let data = data.trim();
    if data == "[DONE]" {
        items.push(SseItem::Done);
        return;
    }
    let Ok(chunk) = serde_json::from_str::<Value>(data) else {
        return;
    };
    if let Some(error) = chunk.get("error") {
        let message = error
            .get("message")
            .and_then(Value::as_str)
            .or_else(|| error.as_str())
            .unwrap_or("The server reported an error.");
        items.push(SseItem::Error(message.to_owned()));
        return;
    }
    let delta = &chunk["choices"][0]["delta"];
    if let Some(text) = delta["reasoning_content"]
        .as_str()
        .filter(|t| !t.is_empty())
    {
        items.push(SseItem::Reasoning(text.to_owned()));
    }
    if let Some(text) = delta["content"].as_str().filter(|t| !t.is_empty()) {
        items.push(SseItem::Delta(text.to_owned()));
    }
    if let Some(stats) = stats_of(&chunk) {
        items.push(SseItem::Stats(stats));
    }
}

fn stats_of(chunk: &Value) -> Option<Stats> {
    let n = |v: &Value| v.as_u64().unwrap_or(0);
    if let Some(t) = chunk.get("timings").filter(|t| t.is_object()) {
        return Some(Stats {
            prompt_tokens: n(&t["prompt_n"]),
            generated_tokens: n(&t["predicted_n"]),
            tokens_per_second: t["predicted_per_second"].as_f64().unwrap_or(0.0),
            duration_ms: (t["prompt_ms"].as_f64().unwrap_or(0.0)
                + t["predicted_ms"].as_f64().unwrap_or(0.0))
            .round() as u64,
        });
    }
    chunk.get("usage").filter(|u| u.is_object()).map(|u| Stats {
        prompt_tokens: n(&u["prompt_tokens"]),
        generated_tokens: n(&u["completion_tokens"]),
        ..Stats::default()
    })
}

fn status_message(status: reqwest::StatusCode, body: &str) -> String {
    match status.as_u16() {
        401 | 403 => "The server did not accept Dockyard's API key. Restart the server.".into(),
        503 => "The model is loading. Try again in a moment.".into(),
        code => {
            let detail = serde_json::from_str::<Value>(body)
                .ok()
                .and_then(|v| v["error"]["message"].as_str().map(str::to_owned))
                .unwrap_or_default();
            if detail.is_empty() {
                format!("The server refused the request (error {code}).")
            } else {
                format!("The server refused the request: {detail}")
            }
        }
    }
}

/// Buffers text and releases it at most every `FLUSH_EVERY`.
struct Batch {
    reasoning: String,
    text: String,
    last: Instant,
}

impl Batch {
    fn new() -> Self {
        Self {
            reasoning: String::new(),
            text: String::new(),
            last: Instant::now() - FLUSH_EVERY,
        }
    }
    fn pending(&self) -> bool {
        !self.reasoning.is_empty() || !self.text.is_empty()
    }
    fn flush(&mut self, emit: &Emit) {
        if !self.reasoning.is_empty() {
            emit(PlaygroundEvent::Reasoning {
                text: std::mem::take(&mut self.reasoning),
            });
        }
        if !self.text.is_empty() {
            emit(PlaygroundEvent::Delta {
                text: std::mem::take(&mut self.text),
            });
        }
        self.last = Instant::now();
    }
}

/// Sends the request and streams events until the reply ends.
pub async fn run(addr: SocketAddr, key: Option<String>, body: Value, emit: Emit) {
    let url = format!("http://{addr}/v1/chat/completions");
    stream_to(&url, key.as_deref(), &body, &emit).await;
}

async fn stream_to(url: &str, key: Option<&str>, body: &Value, emit: &Emit) {
    let error = |message: &str| {
        emit(PlaygroundEvent::Error {
            message: message.to_owned(),
        })
    };
    let Ok(client) = reqwest::Client::builder()
        .no_proxy()
        .connect_timeout(Duration::from_secs(5))
        .build()
    else {
        return error("Dockyard could not prepare the request.");
    };
    let mut request = client.post(url).json(body);
    if let Some(key) = key {
        request = request.bearer_auth(key);
    }
    let response = match request.send().await {
        Ok(r) => r,
        Err(e) if e.is_connect() => return error("Start the server first."),
        Err(_) => return error("Dockyard could not reach the server."),
    };
    let status = response.status();
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        return error(&status_message(status, &text));
    }

    let started = Instant::now();
    let mut parser = SseParser::default();
    let mut batch = Batch::new();
    let mut stats = None;
    let mut stream = response.bytes_stream();
    loop {
        let next = if batch.pending() {
            let wait = FLUSH_EVERY.saturating_sub(batch.last.elapsed());
            tokio::select! {
                chunk = stream.next() => chunk,
                () = tokio::time::sleep(wait) => {
                    batch.flush(emit);
                    continue;
                }
            }
        } else {
            stream.next().await
        };
        let Some(chunk) = next else { break };
        let Ok(bytes) = chunk else {
            batch.flush(emit);
            return error("The connection to the server was lost.");
        };
        for item in parser.feed(&bytes) {
            match item {
                SseItem::Reasoning(t) => batch.reasoning.push_str(&t),
                SseItem::Delta(t) => batch.text.push_str(&t),
                SseItem::Stats(s) => stats = Some(s),
                SseItem::Error(m) => {
                    batch.flush(emit);
                    return error(&m);
                }
                SseItem::Done => {}
            }
        }
        if batch.pending() && batch.last.elapsed() >= FLUSH_EVERY {
            batch.flush(emit);
        }
    }
    batch.flush(emit);
    let stats = stats.unwrap_or_default();
    let duration_ms = if stats.duration_ms > 0 {
        stats.duration_ms
    } else {
        started.elapsed().as_millis() as u64
    };
    emit(PlaygroundEvent::Done {
        prompt_tokens: stats.prompt_tokens,
        generated_tokens: stats.generated_tokens,
        tokens_per_second: stats.tokens_per_second,
        duration_ms,
    });
}

/// The replies in flight, so one can be cancelled by id.
#[derive(Default)]
pub struct Playground {
    next: AtomicU64,
    active: Arc<Mutex<HashMap<u64, tauri::async_runtime::JoinHandle<()>>>>,
}

impl Playground {
    pub fn start(&self, addr: SocketAddr, key: Option<String>, body: Value, emit: Emit) -> u64 {
        let id = self.next.fetch_add(1, Ordering::Relaxed) + 1;
        let active = Arc::clone(&self.active);
        let handle = tauri::async_runtime::spawn(async move {
            run(addr, key, body, emit).await;
            if let Ok(mut map) = active.lock() {
                map.remove(&id);
            }
        });
        if let Ok(mut map) = self.active.lock() {
            // A reply that already finished has removed nothing yet; the
            // handle is simply dropped by the next cancel or stays small.
            map.insert(id, handle);
        }
        id
    }

    /// Aborts the task, which drops the HTTP request and so stops generation
    /// on the server. Emits no further event.
    pub fn cancel(&self, id: u64) {
        if let Ok(mut map) = self.active.lock()
            && let Some(handle) = map.remove(&id)
        {
            handle.abort();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    fn msg(role: Role, content: &str) -> ChatMessage {
        ChatMessage {
            role,
            content: content.into(),
        }
    }

    #[test]
    fn builds_request_and_validates() {
        let m = [msg(Role::User, "hi")];
        let body = build_request(Some("a"), &m, Some(0.5)).unwrap();
        assert_eq!(body["stream"], true);
        assert_eq!(body["model"], "a");
        assert_eq!(body["messages"][0]["role"], "user");
        assert!(
            build_request(None, &m, None)
                .unwrap()
                .get("model")
                .is_none()
        );
        assert!(build_request(None, &m, Some(2.5)).is_err());
        assert!(build_request(None, &[], None).is_err());
        let many = vec![msg(Role::User, "x"); 201];
        assert!(build_request(None, &many, None).is_err());
        let big = [msg(Role::User, &"x".repeat(1_000_001))];
        assert!(build_request(None, &big, None).is_err());
    }

    #[test]
    fn parses_across_chunk_boundaries() {
        let text = "data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"th\"}}]}\n\n\
data: {\"choices\":[{\"delta\":{\"content\":\"héllo\"}}]}\n\n\
data: {\"choices\":[{\"delta\":{}}],\"timings\":{\"prompt_n\":3,\"predicted_n\":5,\"predicted_per_second\":12.5,\"prompt_ms\":10.0,\"predicted_ms\":90.0}}\n\ndata: [DONE]\n\n";
        let bytes = text.as_bytes();
        let mut parser = SseParser::default();
        let mut items = Vec::new();
        for b in bytes.chunks(7) {
            items.extend(parser.feed(b));
        }
        assert_eq!(
            items,
            vec![
                SseItem::Reasoning("th".into()),
                SseItem::Delta("héllo".into()),
                SseItem::Stats(Stats {
                    prompt_tokens: 3,
                    generated_tokens: 5,
                    tokens_per_second: 12.5,
                    duration_ms: 100
                }),
                SseItem::Done,
            ]
        );
    }

    #[test]
    fn falls_back_to_usage_and_reports_errors() {
        let mut p = SseParser::default();
        let items = p.feed(
            b"data: {\"usage\":{\"prompt_tokens\":2,\"completion_tokens\":4}}\ndata: {\"error\":{\"message\":\"boom\"}}\n",
        );
        assert_eq!(items.len(), 2);
        assert_eq!(items[1], SseItem::Error("boom".into()));
    }

    fn stub(status: &str, body: String) -> (String, std::thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!(
            "http://{}/v1/chat/completions",
            listener.local_addr().unwrap()
        );
        let status = status.to_owned();
        let h = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut buf = [0u8; 8192];
            let n = s.read(&mut buf).unwrap();
            let head = format!(
                "HTTP/1.1 {status}\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            s.write_all(head.as_bytes()).unwrap();
            s.write_all(body.as_bytes()).unwrap();
            String::from_utf8_lossy(&buf[..n]).to_string()
        });
        (url, h)
    }

    fn collect(url: &str, key: Option<&str>) -> Vec<PlaygroundEvent> {
        let events = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&events);
        let emit: Emit = Box::new(move |e| sink.lock().unwrap().push(e));
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(stream_to(url, key, &json!({"stream": true}), &emit));
        std::mem::take(&mut *events.lock().unwrap())
    }

    #[test]
    fn streams_from_a_local_server_with_key() {
        let body = "data: {\"choices\":[{\"delta\":{\"content\":\"a\"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"b\"}}],\"timings\":{\"prompt_n\":1,\"predicted_n\":2,\"predicted_per_second\":3.0,\"prompt_ms\":1.0,\"predicted_ms\":2.0}}\n\ndata: [DONE]\n\n".to_string();
        let (url, h) = stub("200 OK", body);
        let events = collect(&url, Some("sekret"));
        let request = h.join().unwrap().to_lowercase();
        assert!(request.contains("authorization: bearer sekret"));
        let text: String = events
            .iter()
            .filter_map(|e| match e {
                PlaygroundEvent::Delta { text } => Some(text.as_str()),
                _ => None,
            })
            .collect();
        assert_eq!(text, "ab");
        assert_eq!(
            events.last(),
            Some(&PlaygroundEvent::Done {
                prompt_tokens: 1,
                generated_tokens: 2,
                tokens_per_second: 3.0,
                duration_ms: 3
            })
        );
    }

    #[test]
    fn maps_statuses_to_plain_errors() {
        let (url, h) = stub("503 Service Unavailable", "{}".into());
        let events = collect(&url, None);
        h.join().unwrap();
        assert_eq!(
            events,
            vec![PlaygroundEvent::Error {
                message: "The model is loading. Try again in a moment.".into()
            }]
        );
    }

    #[test]
    fn serialises_events_as_tagged_camel_case() {
        let v = serde_json::to_value(PlaygroundEvent::Done {
            prompt_tokens: 1,
            generated_tokens: 2,
            tokens_per_second: 3.0,
            duration_ms: 4,
        })
        .unwrap();
        assert_eq!(
            v,
            json!({"kind":"done","promptTokens":1,"generatedTokens":2,"tokensPerSecond":3.0,"durationMs":4})
        );
    }
}
