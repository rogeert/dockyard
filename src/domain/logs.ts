import type { LogLine, LogStream } from "./server";

export type LogLevel = "info" | "warn" | "error";

export const LOG_LEVELS: readonly LogLevel[] = ["info", "warn", "error"];

export const LEVEL_LABELS: Record<LogLevel, string> = {
  info: "Info",
  warn: "Warning",
  error: "Error",
};

export type LogField = { label: string; value: string };

/** One line of output, read into the parts the inspector filters and shows. */
export type ParsedLog = {
  seq: number;
  atMs: number;
  stream: LogStream;
  level: LogLevel;
  /** "server", "requests", "dockyard" or "model:<name>"; the filter key. */
  sourceKey: string;
  /** What the source column and chips show. */
  sourceLabel: string;
  /** The text without the timestamp and the level letter. */
  message: string;
  fields: LogField[];
  /** Plain-language advice for known problems. */
  hint: string | null;
  /** The line as llama-server printed it. */
  raw: string;
  /** Lower case text to search in. */
  haystack: string;
};

const PORT_PREFIX = /^\[(\d+)\] /;
const STAMPED = /^\d+\.\d{2}\.\d{3}\.\d{3} ([IWDE]) (.*)$/s;
const SPAWN = /spawning server instance with name=(.+) on port (\d+)/;
const LOADING = /load_model: loading model '(.+)'/;
const TIMING =
  /print_timing: id\s+\d+ \| task (\d+) \|\s+(prompt eval|eval|total) time =\s+([\d.]+) ms \/\s+(\d+) tokens?(?: \(\s*([\d.]+) ms per token,\s+([\d.]+) tokens per second\))?/;

export const PORT_IN_USE =
  /address already in use|couldn'?t bind|bind(?:ing)? .*fail|only one usage of each socket|eaddrinuse|port \d+ (?:is )?(?:already )?(?:in use|taken)/i;
const OUT_OF_MEMORY =
  /failed to allocate|out of memory|cudamalloc failed|unable to allocate|erroroutofdevicememory|insufficient memory/i;
const MODEL_NOT_FOUND =
  /model '[^']*' not found|model not found|no such model|\b404\b.*not found/i;
const CONTEXT_FULL =
  /exceeds the (?:available )?context|context (?:size )?(?:has been )?exceeded|prompt is too long|context is full|too long for the context|input is too large/i;

/** Whether a message says the port is taken, so a different one is needed. */
export function isPortInUse(message: string): boolean {
  return PORT_IN_USE.test(message);
}

/** Advice for a known problem, or null. */
export function hintFor(text: string): string | null {
  if (PORT_IN_USE.test(text)) {
    return "Another program is using this port. Choose a different port in Connection on the Server page, or close the other program.";
  }
  if (OUT_OF_MEMORY.test(text)) {
    return "The model does not fit in memory. Try a smaller quantisation, a lower context size or fewer GPU layers under Launch flags, or unload another model.";
  }
  if (MODEL_NOT_FOUND.test(text)) {
    return "The app asked for a model name the server does not have. Use a name from GET /v1/models, shown under Models for apps on the Server page.";
  }
  if (CONTEXT_FULL.test(text)) {
    return "The prompt is longer than the context window. Raise the context size under Launch flags, or send less text.";
  }
  return null;
}

function guessLevel(text: string, stream: LogStream): LogLevel {
  if (stream === "dockyard") {
    return /crash|unexpected|exited with|could not|failed|error/i.test(text)
      ? "error"
      : "info";
  }
  if (/\b(error|fatal|failed|exception|panic)\b/i.test(text)) return "error";
  if (/\bwarn(ing)?\b/i.test(text)) return "warn";
  return "info";
}

function letterLevel(letter: string): LogLevel {
  if (letter === "E") return "error";
  if (letter === "W") return "warn";
  return "info";
}

/** What learning from earlier lines gives later ones: which port is which model. */
export type LogContext = { ports: Map<string, string> };

export function emptyLogContext(): LogContext {
  return { ports: new Map() };
}

function field(label: string, value: string | number): LogField {
  return { label, value: String(value) };
}

/** Reads one line. Pass the context from the lines before it. */
export function parseLogLine(line: LogLine, context: LogContext): ParsedLog {
  let text = line.text;
  let port: string | null = null;
  const prefixed = PORT_PREFIX.exec(text);
  if (prefixed?.[1]) {
    port = prefixed[1];
    text = text.slice(prefixed[0].length);
  }

  const stamped = STAMPED.exec(text);
  const level = stamped?.[1]
    ? letterLevel(stamped[1])
    : guessLevel(text, line.stream);
  // "srv          load: x" becomes "srv load: x": the padding only aligns columns.
  const message = (stamped?.[2] ?? text).replace(/^(\w+)\s{2,}/, "$1 ").trim();

  const spawn = SPAWN.exec(message);
  if (spawn?.[1] && spawn[2]) context.ports.set(spawn[2], spawn[1]);
  const model = port ? (context.ports.get(port) ?? null) : null;

  const fields: LogField[] = [];
  let sourceKey: string;
  let sourceLabel: string;
  const timing = TIMING.exec(message);

  if (line.stream === "dockyard") {
    sourceKey = "dockyard";
    sourceLabel = "Dockyard";
  } else if (timing) {
    sourceKey = "requests";
    sourceLabel = "Requests";
    const phase = timing[2];
    fields.push(
      field(
        "Phase",
        phase === "prompt eval"
          ? "Prompt"
          : phase === "eval"
            ? "Generation"
            : "Total",
      ),
    );
    if (model) fields.push(field("Model", model));
    fields.push(
      field("Task", timing[1] ?? ""),
      field("Time", `${timing[3]} ms`),
      field("Tokens", timing[4] ?? ""),
    );
    if (timing[6]) fields.push(field("Speed", `${timing[6]} tok/s`));
    if (timing[5]) fields.push(field("Per token", `${timing[5]} ms`));
  } else if (model) {
    sourceKey = `model:${model}`;
    sourceLabel = model;
  } else if (port) {
    sourceKey = `model:port ${port}`;
    sourceLabel = `port ${port}`;
  } else {
    sourceKey = "server";
    sourceLabel = "Server";
  }

  if (!timing) {
    if (port) fields.push(field("Instance port", port));
    if (spawn?.[1] && spawn[2]) {
      fields.push(field("Model", spawn[1]), field("Port", spawn[2]));
    }
    const loading = LOADING.exec(message);
    if (loading?.[1]) fields.push(field("File", loading[1]));
  }

  const hint = level === "info" ? null : hintFor(message);
  return {
    seq: line.seq,
    atMs: line.atMs,
    stream: line.stream,
    level,
    sourceKey,
    sourceLabel,
    message,
    fields,
    hint,
    raw: line.text,
    haystack: [message, sourceLabel, ...fields.map((f) => f.value)]
      .join("\n")
      .toLowerCase(),
  };
}

/** Parsed lines kept between updates, so a new batch costs only the new lines. */
export type LogParseState = {
  context: LogContext;
  bySeq: Map<number, ParsedLog>;
  lines: ParsedLog[];
};

export function emptyParseState(): LogParseState {
  return { context: emptyLogContext(), bySeq: new Map(), lines: [] };
}

/**
 * Parses lines in order, reusing what was parsed before by sequence number.
 * Lines that have left the buffer are forgotten.
 */
export function parseLogLines(
  lines: readonly LogLine[],
  previous: LogParseState,
): LogParseState {
  const bySeq = new Map<number, ParsedLog>();
  const parsed: ParsedLog[] = [];
  for (const line of lines) {
    const known = previous.bySeq.get(line.seq);
    const next = known ?? parseLogLine(line, previous.context);
    bySeq.set(line.seq, next);
    parsed.push(next);
  }
  return { context: previous.context, bySeq, lines: parsed };
}

export type LevelFilter = LogLevel | "all";
export type LogFilter = {
  query: string;
  level: LevelFilter;
  /** A source key, or "all". */
  source: string;
};

export const NO_FILTER: LogFilter = { query: "", level: "all", source: "all" };

export function isFiltered(filter: LogFilter): boolean {
  return (
    filter.query.trim() !== "" ||
    filter.level !== "all" ||
    filter.source !== "all"
  );
}

function matches(
  line: ParsedLog,
  needle: string,
  source: string,
  level: LevelFilter,
): boolean {
  if (source !== "all" && line.sourceKey !== source) return false;
  if (level !== "all" && line.level !== level) return false;
  return needle === "" || line.haystack.includes(needle);
}

export function filterLogs(
  lines: readonly ParsedLog[],
  filter: LogFilter,
): ParsedLog[] {
  const needle = filter.query.trim().toLowerCase();
  return lines.filter((line) =>
    matches(line, needle, filter.source, filter.level),
  );
}

/** Lines per level for the current search and source, ignoring the level. */
export function countByLevel(
  lines: readonly ParsedLog[],
  filter: LogFilter,
): Record<LevelFilter, number> {
  const needle = filter.query.trim().toLowerCase();
  const counts: Record<LevelFilter, number> = {
    all: 0,
    info: 0,
    warn: 0,
    error: 0,
  };
  for (const line of lines) {
    if (!matches(line, needle, filter.source, "all")) continue;
    counts.all += 1;
    counts[line.level] += 1;
  }
  return counts;
}

export type SourceChip = { key: string; label: string };

/** The sources present: server, each model, requests, then Dockyard. */
export function listSources(lines: readonly ParsedLog[]): SourceChip[] {
  const found = new Map<string, string>();
  for (const line of lines) {
    if (!found.has(line.sourceKey)) found.set(line.sourceKey, line.sourceLabel);
  }
  const rank = (key: string) =>
    key === "server" ? 0 : key === "requests" ? 2 : key === "dockyard" ? 3 : 1;
  return [...found]
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => rank(a.key) - rank(b.key));
}

export type TextPart = { text: string; hit: boolean };

/** Splits text so the parts matching the search can be marked. */
export function highlight(text: string, query: string): TextPart[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return [{ text, hit: false }];
  const lower = text.toLowerCase();
  const parts: TextPart[] = [];
  let from = 0;
  for (;;) {
    const at = lower.indexOf(needle, from);
    if (at === -1) break;
    if (at > from) parts.push({ text: text.slice(from, at), hit: false });
    parts.push({ text: text.slice(at, at + needle.length), hit: true });
    from = at + needle.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), hit: false });
  return parts.length > 0 ? parts : [{ text, hit: false }];
}

const RANK: Record<LogLevel, number> = { info: 0, warn: 1, error: 2 };

export type TimelineBucket = {
  startMs: number;
  endMs: number;
  count: number;
  worst: LogLevel;
  /** The first line of the worst level here, for a click to select. */
  firstNotableSeq: number | null;
};

/** Events over the run, in equal slices of time, coloured by worst level. */
export function buildTimeline(
  lines: readonly ParsedLog[],
  buckets = 20,
): TimelineBucket[] {
  const first = lines[0];
  const last = lines.at(-1);
  if (!first || !last) return [];
  const start = first.atMs;
  const span = Math.max(last.atMs - start, buckets);
  const width = span / buckets;
  const result: TimelineBucket[] = Array.from({ length: buckets }, (_, i) => ({
    startMs: start + i * width,
    endMs: start + (i + 1) * width,
    count: 0,
    worst: "info",
    firstNotableSeq: null,
  }));
  for (const line of lines) {
    const index = Math.min(
      buckets - 1,
      Math.max(0, Math.floor((line.atMs - start) / width)),
    );
    const bucket = result[index];
    if (!bucket) continue;
    if (bucket.count === 0 || RANK[line.level] > RANK[bucket.worst]) {
      bucket.worst = line.level;
      bucket.firstNotableSeq = line.seq;
    }
    bucket.count += 1;
  }
  return result;
}

/** HH:MM:SS in the person's clock. */
export function formatLogTime(atMs: number): string {
  return new Date(atMs).toLocaleTimeString("en-GB", { hour12: false });
}

export function logLineJson(line: ParsedLog): string {
  return JSON.stringify(
    {
      seq: line.seq,
      time: new Date(line.atMs).toISOString(),
      level: line.level,
      source: line.sourceLabel,
      message: line.message,
      fields: Object.fromEntries(line.fields.map((f) => [f.label, f.value])),
      raw: line.raw,
    },
    null,
    2,
  );
}

/** Lines as plain text, one per line, for copying. */
export function logsAsText(lines: readonly ParsedLog[]): string {
  return lines
    .map((line) => `${formatLogTime(line.atMs)} ${line.raw}`)
    .join("\n");
}

export function isIssue(line: ParsedLog): boolean {
  return line.level !== "info";
}

/**
 * The lines to draw: the newest `limit`, or, when `anchorSeq` is an older
 * line, a window of `limit` lines around it.
 */
export function windowLines(
  lines: readonly ParsedLog[],
  limit: number,
  anchorSeq: number | null,
): ParsedLog[] {
  if (lines.length <= limit) return [...lines];
  if (anchorSeq !== null) {
    const index = lines.findIndex((line) => line.seq === anchorSeq);
    if (index !== -1 && index < lines.length - limit) {
      const start = Math.max(0, index - Math.floor(limit / 2));
      return lines.slice(start, start + limit);
    }
  }
  return lines.slice(-limit);
}

/** "5 s", "2 min" or "1 h 10 min", for the width of a timeline bar. */
export function formatSpan(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
