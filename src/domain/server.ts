import { integer, ParseError, record, string } from "./parse";

/** Mirrors `src-tauri/src/server/manager.rs`: one model, or all of them. */
export type ServedModel = (
  | { mode: "single"; id: string; name: string }
  | { mode: "router" }
) & {
  host: string;
  port: number;
};

export const LOAD_STATES = [
  "unloaded",
  "loading",
  "loaded",
  "sleeping",
  "failed",
] as const;
export type LoadState = (typeof LOAD_STATES)[number];

/** Mirrors `RouterModel` in `src-tauri/src/server/router.rs`. */
export type RouterModel = {
  /** Dockyard's model id. */
  id: string;
  /** The name apps send in the request's `model` field. */
  alias: string;
  state: LoadState;
  /** GPU memory in bytes while loaded, once known. */
  gpuMemory: number | null;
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
  | { kind: "status"; status: ServerStatus }
  | { kind: "logs"; lines: LogLine[] }
  | { kind: "models"; models: RouterModel[] };

export type ServerConnection = {
  status: ServerStatus;
  logs: LogLine[];
  models: RouterModel[];
  binaryAvailable: boolean;
};

function parseModel(value: unknown): ServedModel {
  const r = record(value, "The served model");
  const host = string(r.host, "The host");
  const port = integer(r.port, "The port");
  if (r.mode === "router") return { mode: "router", host, port };
  if (r.mode === "single") {
    return {
      mode: "single",
      id: string(r.id, "The model id"),
      name: string(r.name, "The model name"),
      host,
      port,
    };
  }
  throw new ParseError("The serve mode is not one Dockyard knows.");
}

function isLoadState(value: unknown): value is LoadState {
  return LOAD_STATES.some((state) => state === value);
}

function parseRouterModels(value: unknown): RouterModel[] {
  if (!Array.isArray(value))
    throw new ParseError("The router's models are not a list.");
  return value.map((item) => {
    const r = record(item, "A router model");
    if (!isLoadState(r.state))
      throw new ParseError("A model has an unknown load state.");
    return {
      id: string(r.id, "The model id"),
      alias: string(r.alias, "The model name"),
      state: r.state,
      gpuMemory:
        r.gpuMemory === null || r.gpuMemory === undefined
          ? null
          : integer(r.gpuMemory, "The model's GPU memory"),
    };
  });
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
  if (r.kind === "models")
    return { kind: "models", models: parseRouterModels(r.models) };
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
    models: parseRouterModels(r.models),
    binaryAvailable: r.binaryAvailable,
  };
}

/** Progress of downloading the pinned llama-server build. */
export type InstallEvent =
  | { state: "downloading"; received: number; total: number }
  | { state: "unpacking" };

/** Where downloading llama-server stands in this window. */
export type InstallState =
  { state: "idle" } | InstallEvent | { state: "failed"; message: string };

export function parseInstallEvent(value: unknown): InstallEvent {
  const r = record(value, "An install event");
  if (r.state === "unpacking") return { state: "unpacking" };
  if (r.state === "downloading") {
    return {
      state: "downloading",
      received: integer(r.received, "The bytes received"),
      total: integer(r.total, "The download size"),
    };
  }
  throw new ParseError("An install event has an unknown state.");
}

/** The label of the install button for each state. */
export function installLabel(install: InstallState): string {
  switch (install.state) {
    case "idle":
      return "llama-server missing";
    case "failed":
      return "Retry llama-server download";
    case "unpacking":
      return "Installing llama-server…";
    case "downloading": {
      const percent =
        install.total > 0
          ? Math.min(100, Math.floor((install.received / install.total) * 100))
          : 0;
      return `Downloading llama-server ${percent}%`;
    }
  }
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

/** The single model being served, or null when stopped or in router mode. */
export function servedModelId(status: ServerStatus): string | null {
  if (status.state === "stopped" || status.model.mode !== "single") return null;
  return status.model.id;
}

/** Whether the server running (or starting) serves every model. */
export function isRouter(status: ServerStatus): boolean {
  return status.state !== "stopped" && status.model.mode === "router";
}

/** How the server names what it serves, for status lines. */
export function servedLabel(model: ServedModel): string {
  return model.mode === "single" ? model.name : "All models";
}

/** The models taking memory now: loaded, loading or asleep. */
export function activeModels(models: readonly RouterModel[]): RouterModel[] {
  return models.filter(
    (model) =>
      model.state === "loaded" ||
      model.state === "loading" ||
      model.state === "sleeping",
  );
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
  /** In router mode no model is picked: apps choose. */
  mode: "single" | "router";
  model: { complete: boolean } | null;
  /** Complete models installed, for router mode. */
  installed: number;
}): string | null {
  if (!input.binaryAvailable) {
    return "llama-server is missing. Download it first.";
  }
  if (isBusy(input.status))
    return "Wait for the server to finish starting or stopping.";
  if (input.mode === "router")
    return input.installed > 0 ? null : "Download a model first.";
  if (!input.model) return "Pick a model first.";
  if (!input.model.complete) return "This model is missing parts.";
  return null;
}

/** One answered request, from llama-server's timing lines. */
export type RequestTiming = {
  task: number;
  /** In router mode, the model that answered. */
  model: string | null;
  atMs: number;
  promptTokens: number;
  generatedTokens: number;
  tokensPerSecond: number;
  /** Prompt processing speed, 0 when the prompt came from the cache. */
  promptTokensPerSecond: number;
  /** Prompt plus generation, from the "total time" line. */
  durationMs: number;
};

/** Router mode prefixes each model's lines with its port. */
const INSTANCE = /^\[(\d+)\] /;
const SPAWN = /spawning server instance with name=(.+) on port (\d+)/;

const TIMING =
  /print_timing: id\s+\d+ \| task (\d+) \|\s+(prompt eval|eval|total) time =\s+([\d.]+) ms \/\s+(\d+) tokens(?: \(\s*[\d.]+ ms per token,\s+([\d.]+) tokens per second\))?/;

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
  // Task numbers restart for every model the router loads, so a request is
  // known by its instance's port and its task.
  const byTask = new Map<
    string,
    Partial<RequestTiming> & { done?: boolean; order: number }
  >();
  // A port can be reused by the next model the router loads, so each spawn
  // starts a new run on that port.
  const names = new Map<string, string>();
  const runs = new Map<string, number>();
  for (const line of logs.slice(from)) {
    const spawn = SPAWN.exec(line.text);
    if (spawn?.[1] && spawn[2]) {
      names.set(spawn[2], spawn[1]);
      runs.set(spawn[2], (runs.get(spawn[2]) ?? 0) + 1);
      continue;
    }
    const match = TIMING.exec(line.text);
    if (!match) continue;
    const port = INSTANCE.exec(line.text)?.[1] ?? "";
    const task = Number(match[1]);
    const key = `${port}:${runs.get(port) ?? 0}:${task}`;
    const entry = byTask.get(key) ?? {
      task,
      model: port ? (names.get(port) ?? null) : null,
      order: byTask.size,
    };
    const ms = Number(match[3]);
    const tokens = Number(match[4]);
    const perSecond = Number(match[5] ?? 0);
    if (match[2] === "prompt eval") {
      entry.promptTokens = tokens;
      entry.promptTokensPerSecond = perSecond;
    }
    if (match[2] === "eval") {
      entry.generatedTokens = tokens;
      entry.tokensPerSecond = perSecond;
    }
    if (match[2] === "total") {
      entry.done = true;
      entry.atMs = line.atMs;
      entry.durationMs = ms;
    }
    byTask.set(key, entry);
  }
  const done: (RequestTiming & { order: number })[] = [];
  for (const entry of byTask.values()) {
    if (!entry.done || entry.task === undefined || entry.atMs === undefined)
      continue;
    done.push({
      task: entry.task,
      model: entry.model ?? null,
      order: entry.order,
      atMs: entry.atMs,
      promptTokens: entry.promptTokens ?? 0,
      generatedTokens: entry.generatedTokens ?? 0,
      tokensPerSecond: entry.tokensPerSecond ?? 0,
      promptTokensPerSecond: entry.promptTokensPerSecond ?? 0,
      durationMs: entry.durationMs ?? 0,
    });
  }
  return done
    .sort((a, b) => b.atMs - a.atMs || b.order - a.order)
    .map(({ order: _, ...timing }) => timing);
}

export type RequestStats = {
  count: number;
  /** Mean generation speed over requests that generated tokens. */
  averageTokensPerSecond: number;
  promptTokens: number;
  generatedTokens: number;
  /** Requests per model, busiest first; null is the single served model. */
  byModel: { model: string | null; count: number }[];
};

/** Totals for the request log's summary tiles. */
export function requestStats(requests: readonly RequestTiming[]): RequestStats {
  let speedSum = 0;
  let speedCount = 0;
  let promptTokens = 0;
  let generatedTokens = 0;
  const counts = new Map<string | null, number>();
  for (const request of requests) {
    promptTokens += request.promptTokens;
    generatedTokens += request.generatedTokens;
    if (request.generatedTokens > 0 && request.tokensPerSecond > 0) {
      speedSum += request.tokensPerSecond;
      speedCount += 1;
    }
    counts.set(request.model, (counts.get(request.model) ?? 0) + 1);
  }
  return {
    count: requests.length,
    averageTokensPerSecond: speedCount ? speedSum / speedCount : 0,
    promptTokens,
    generatedTokens,
    byModel: [...counts.entries()]
      .map(([model, count]) => ({ model, count }))
      .sort((a, b) => b.count - a.count),
  };
}
