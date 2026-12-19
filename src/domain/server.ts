import { integer, ParseError, record, string } from "./parse";

/** Mirrors `src-tauri/src/server/manager.rs`. */
export type ServedModel = {
  id: string;
  name: string;
  host: string;
  port: number;
};

export type ServerStatus =
  | { state: "stopped" }
  | { state: "starting"; model: ServedModel; sinceMs: number }
  | { state: "running"; model: ServedModel; sinceMs: number; readyMs: number }
  | { state: "stopping"; model: ServedModel }
  | { state: "crashed"; model: ServedModel; message: string };

export type LogStream = "out" | "err" | "dockyard";

export type LogLine = {
  seq: number;
  atMs: number;
  stream: LogStream;
  text: string;
};

export type ServerEvent =
  { kind: "status"; status: ServerStatus } | { kind: "logs"; lines: LogLine[] };

export type ServerConnection = {
  status: ServerStatus;
  logs: LogLine[];
  binaryAvailable: boolean;
};

function parseModel(value: unknown): ServedModel {
  const r = record(value, "The served model");
  return {
    id: string(r.id, "The model id"),
    name: string(r.name, "The model name"),
    host: string(r.host, "The host"),
    port: integer(r.port, "The port"),
  };
}

export function parseServerStatus(value: unknown): ServerStatus {
  const r = record(value, "The server status");
  switch (r.state) {
    case "stopped":
      return { state: "stopped" };
    case "starting":
      return {
        state: "starting",
        model: parseModel(r.model),
        sinceMs: integer(r.sinceMs, "The start time"),
      };
    case "running":
      return {
        state: "running",
        model: parseModel(r.model),
        sinceMs: integer(r.sinceMs, "The start time"),
        readyMs: integer(r.readyMs, "The ready time"),
      };
    case "stopping":
      return { state: "stopping", model: parseModel(r.model) };
    case "crashed":
      return {
        state: "crashed",
        model: parseModel(r.model),
        message: string(r.message, "The crash message"),
      };
    default:
      throw new ParseError("The server status is not one Dockyard knows.");
  }
}

function parseStream(value: unknown): LogStream {
  if (value === "out" || value === "err" || value === "dockyard") return value;
  throw new ParseError("A log line has an unknown stream.");
}

function parseLine(value: unknown): LogLine {
  const r = record(value, "A log line");
  return {
    seq: integer(r.seq, "A log line number"),
    atMs: integer(r.atMs, "A log time"),
    stream: parseStream(r.stream),
    text: string(r.text, "A log line"),
  };
}

function parseLines(value: unknown): LogLine[] {
  if (!Array.isArray(value))
    throw new ParseError("The log lines are not a list.");
  return value.map(parseLine);
}

export function parseServerEvent(value: unknown): ServerEvent {
  const r = record(value, "A server event");
  if (r.kind === "status")
    return { kind: "status", status: parseServerStatus(r.status) };
  if (r.kind === "logs") return { kind: "logs", lines: parseLines(r.lines) };
  throw new ParseError("A server event has an unknown kind.");
}

export function parseServerConnection(value: unknown): ServerConnection {
  const r = record(value, "The server connection");
  if (typeof r.binaryAvailable !== "boolean") {
    throw new ParseError("Whether llama-server is installed is missing.");
  }
  return {
    status: parseServerStatus(r.status),
    logs: parseLines(r.logs),
    binaryAvailable: r.binaryAvailable,
  };
}

export const STATUS_LABELS: Record<ServerStatus["state"], string> = {
  stopped: "Stopped",
  starting: "Starting",
  running: "Running",
  stopping: "Stopping",
  crashed: "Stopped unexpectedly",
};

/** Whether a start or a stop is in progress, when the buttons wait. */
export function isBusy(status: ServerStatus): boolean {
  return status.state === "starting" || status.state === "stopping";
}

/** Whether there is a process to stop. */
export function canStop(status: ServerStatus): boolean {
  return status.state === "starting" || status.state === "running";
}

export function servedModelId(status: ServerStatus): string | null {
  return status.state === "stopped" ? null : status.model.id;
}

/**
 * Merges lines by sequence number, keeping at most `capacity`, oldest
 * dropped first. Lines can arrive twice (a reconnect replays them) or out of
 * order (a live batch can land before the backlog of a reconnect).
 */
export function appendLogs(
  current: readonly LogLine[],
  added: readonly LogLine[],
  capacity: number,
): LogLine[] {
  const last = current.at(-1)?.seq ?? -1;
  let next: LogLine[];
  if (added.every((line) => line.seq > last)) {
    // The usual case: new lines after the old ones.
    next = current.concat(added);
  } else {
    const bySeq = new Map<number, LogLine>();
    for (const line of current) bySeq.set(line.seq, line);
    for (const line of added) bySeq.set(line.seq, line);
    next = [...bySeq.values()].sort((a, b) => a.seq - b.seq);
  }
  return next.length > capacity ? next.slice(next.length - capacity) : next;
}

export type LogTone = "normal" | "warning" | "error" | "dockyard";

export function logTone(line: LogLine): LogTone {
  if (line.stream === "dockyard") return "dockyard";
  const lower = line.text.toLowerCase();
  if (lower.includes("error") || lower.includes("failed")) return "error";
  if (lower.includes("warn")) return "warning";
  return "normal";
}

/** "2m 05s" or "1h 04m", for uptime. */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

/**
 * Why Start cannot be pressed for a model right now, in words for a
 * tooltip, or null when it can.
 */
export function startBlocker(input: {
  binaryAvailable: boolean;
  status: ServerStatus;
  model: { complete: boolean } | null;
}): string | null {
  if (!input.binaryAvailable) {
    return "llama-server is not installed. In development, run bun run fetch:llama.";
  }
  if (isBusy(input.status))
    return "Wait for the server to finish starting or stopping.";
  if (!input.model) return "Pick a model first.";
  if (!input.model.complete) return "This model is missing parts.";
  return null;
}

/** One answered request, from llama-server's timing lines. */
export type RequestTiming = {
  task: number;
  atMs: number;
  promptTokens: number;
  generatedTokens: number;
  tokensPerSecond: number;
};

const TIMING =
  /print_timing: id\s+\d+ \| task (\d+) \|\s+(prompt eval|eval|total) time =\s+[\d.]+ ms \/\s+(\d+) tokens(?: \(\s*[\d.]+ ms per token,\s+([\d.]+) tokens per second\))?/;

/**
 * Reads the requests of the current run from the log, newest first.
 * llama-server prints a prompt, a generation and a total line per request.
 */
export function requestTimings(logs: readonly LogLine[]): RequestTiming[] {
  // Only lines since the last start belong to this run.
  let from = 0;
  logs.forEach((line, index) => {
    if (line.stream === "dockyard" && line.text.startsWith("Starting "))
      from = index;
  });
  const byTask = new Map<number, Partial<RequestTiming> & { done?: boolean }>();
  for (const line of logs.slice(from)) {
    const match = TIMING.exec(line.text);
    if (!match) continue;
    const task = Number(match[1]);
    const entry = byTask.get(task) ?? { task };
    const tokens = Number(match[3]);
    if (match[2] === "prompt eval") entry.promptTokens = tokens;
    if (match[2] === "eval") {
      entry.generatedTokens = tokens;
      entry.tokensPerSecond = Number(match[4] ?? 0);
    }
    if (match[2] === "total") {
      entry.done = true;
      entry.atMs = line.atMs;
    }
    byTask.set(task, entry);
  }
  const done: RequestTiming[] = [];
  for (const entry of byTask.values()) {
    if (!entry.done || entry.task === undefined || entry.atMs === undefined)
      continue;
    done.push({
      task: entry.task,
      atMs: entry.atMs,
      promptTokens: entry.promptTokens ?? 0,
      generatedTokens: entry.generatedTokens ?? 0,
      tokensPerSecond: entry.tokensPerSecond ?? 0,
    });
  }
  return done.sort((a, b) => b.atMs - a.atMs || b.task - a.task);
}
