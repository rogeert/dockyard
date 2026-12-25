import { parseQuantisation } from "./gguf-name";
import { integer, isRecord, ParseError, record, string } from "./parse";

/** Mirrors the scan types in `src-tauri/src/models/scan.rs`. */
export type ModelFile = { path: string; size: number };

export type GgufInfo = {
  architecture: string | null;
  name: string | null;
  sizeLabel: string | null;
  fileType: number | null;
  contextLength: number | null;
};

export type LocalModel = {
  id: string;
  stem: string;
  folder: string;
  files: ModelFile[];
  size: number;
  modified: number;
  /** When the server last loaded it, ms since 1970; null if never. */
  lastUsed: number | null;
  shardTotal: number | null;
  complete: boolean;
  gguf: GgufInfo | null;
  headerError: string | null;
};

export type PartialFile = { path: string; size: number; modified: number };

export type ScanResult = {
  root: string;
  models: LocalModel[];
  partials: PartialFile[];
};

export type DeleteResult = { bytesFreed: number; filesDeleted: number };

function optionalString(value: unknown, what: string): string | null {
  return value == null ? null : string(value, what);
}

function optionalInteger(value: unknown, what: string): number | null {
  return value == null ? null : integer(value, what);
}

function array(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) throw new ParseError(`${what} is not a list.`);
  return value;
}

function boolean(value: unknown, what: string): boolean {
  if (typeof value !== "boolean")
    throw new ParseError(`${what} is not true or false.`);
  return value;
}

function parseFile(value: unknown): ModelFile {
  const r = record(value, "A model file");
  return {
    path: string(r.path, "A file path"),
    size: integer(r.size, "A file size"),
  };
}

function parseGguf(value: unknown): GgufInfo | null {
  if (value == null) return null;
  const r = record(value, "GGUF details");
  return {
    architecture: optionalString(r.architecture, "The architecture"),
    name: optionalString(r.name, "The model name"),
    sizeLabel: optionalString(r.sizeLabel, "The size label"),
    fileType: optionalInteger(r.fileType, "The file type"),
    contextLength: optionalInteger(r.contextLength, "The context length"),
  };
}

function parseModel(value: unknown): LocalModel {
  const r = record(value, "A model");
  const files = array(r.files, "A model's files").map(parseFile);
  if (files.length === 0) throw new ParseError("A model has no files.");
  return {
    id: string(r.id, "A model id"),
    stem: string(r.stem, "A model name"),
    folder: string(r.folder, "A model folder"),
    files,
    size: integer(r.size, "A model size"),
    modified: integer(r.modified, "A modification time"),
    lastUsed: optionalInteger(r.lastUsed, "A last used time"),
    shardTotal: optionalInteger(r.shardTotal, "A part count"),
    complete: boolean(r.complete, "Whether a model is complete"),
    gguf: parseGguf(r.gguf),
    headerError: optionalString(r.headerError, "A header error"),
  };
}

function parsePartial(value: unknown): PartialFile {
  const r = record(value, "A partial download");
  return {
    path: string(r.path, "A partial download path"),
    size: integer(r.size, "A partial download size"),
    modified: integer(r.modified, "A modification time"),
  };
}

export function parseScanResult(value: unknown): ScanResult {
  const r = record(value, "The scan result");
  return {
    root: string(r.root, "The models folder"),
    models: array(r.models, "The models").map(parseModel),
    partials: array(r.partials, "The partial downloads").map(parsePartial),
  };
}

export function parseDeleteResult(value: unknown): DeleteResult {
  const r = record(value, "The delete result");
  return {
    bytesFreed: integer(r.bytesFreed, "The space freed"),
    filesDeleted: integer(r.filesDeleted, "The files deleted"),
  };
}

/** Mirrors `clean_alias` in `src-tauri/src/server/router.rs`. */
function cleanAlias(raw: string): string {
  return [...raw]
    .filter((c) => !/[\p{Cc}[\];#=]/u.test(c))
    .join("")
    .trim();
}

/**
 * The name apps send to use a model: its file stem, or folder and stem when
 * another model has the same stem. Mirrors the router's preset names.
 */
export function apiName(
  model: Pick<LocalModel, "id" | "stem">,
  all: readonly Pick<LocalModel, "stem">[],
): string {
  const stem = cleanAlias(model.stem);
  const same = all.filter((other) => cleanAlias(other.stem) === stem).length;
  if (same > 1) {
    const slash = model.id.lastIndexOf("/");
    const folder = slash === -1 ? "" : model.id.slice(0, slash);
    return cleanAlias(`${folder}/${stem}`);
  }
  return stem || cleanAlias(model.id);
}

const byApiName = new WeakMap<readonly LocalModel[], Map<string, LocalModel>>();

/**
 * The complete model behind the name in a request, by API name or file stem.
 * The names of one scan are worked out once, as long lists ask for many rows.
 */
export function modelByRequestName(
  models: readonly LocalModel[],
  name: string,
): LocalModel | undefined {
  let names = byApiName.get(models);
  if (!names) {
    names = new Map();
    const complete = models.filter((m) => m.complete);
    for (const model of complete) names.set(model.stem, model);
    for (const model of complete) names.set(apiName(model, complete), model);
    byApiName.set(models, names);
  }
  return names.get(name);
}

export function isVoid(value: unknown): undefined {
  if (value != null && !(isRecord(value) && Object.keys(value).length === 0)) {
    throw new ParseError("Expected no result.");
  }
  return undefined;
}

// llama.cpp's `llama_ftype` values, for models whose file name does not say.
const FILE_TYPES: Record<number, string> = {
  0: "F32",
  1: "F16",
  2: "Q4_0",
  3: "Q4_1",
  7: "Q8_0",
  8: "Q5_0",
  9: "Q5_1",
  10: "Q2_K",
  11: "Q3_K_S",
  12: "Q3_K_M",
  13: "Q3_K_L",
  14: "Q4_K_S",
  15: "Q4_K_M",
  16: "Q5_K_S",
  17: "Q5_K_M",
  18: "Q6_K",
  19: "IQ2_XXS",
  20: "IQ2_XS",
  21: "Q2_K_S",
  22: "IQ3_XS",
  23: "IQ3_XXS",
  24: "IQ1_S",
  25: "IQ4_NL",
  26: "IQ3_S",
  27: "IQ3_M",
  28: "IQ2_S",
  29: "IQ2_M",
  30: "IQ4_XS",
  31: "IQ1_M",
  32: "BF16",
  36: "TQ1_0",
  37: "TQ2_0",
  38: "MXFP4",
};

function fileName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** The quantisation, from the file name first since uploaders' names are more specific. */
export function modelQuant(model: LocalModel): string | null {
  const first = model.files[0];
  const fromName = first ? parseQuantisation(fileName(first.path)) : null;
  if (fromName) return fromName;
  const type = model.gguf?.fileType;
  return type == null ? null : (FILE_TYPES[type] ?? null);
}

/** The name to show: the one in the header if it has one, else the file stem. */
export function modelTitle(model: LocalModel): string {
  const name = model.gguf?.name?.trim();
  return name ? name : model.stem;
}

export const SORTS = ["name", "size", "recent", "used"] as const;
export type ModelSort = (typeof SORTS)[number];

export const SORT_LABELS: Record<ModelSort, string> = {
  name: "Name",
  size: "Largest first",
  recent: "Recently changed",
  used: "Last used",
};

export function isModelSort(value: unknown): value is ModelSort {
  return SORTS.some((sort) => sort === value);
}

/** Filters by any of the words shown for a model, then sorts. */
export function arrangeModels(
  models: readonly LocalModel[],
  query: string,
  sort: ModelSort,
): LocalModel[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = models.filter((model) => {
    const haystack = [
      modelTitle(model),
      model.stem,
      model.folder,
      modelQuant(model) ?? "",
    ]
      .join(" ")
      .toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
  const byName = (a: LocalModel, b: LocalModel) =>
    modelTitle(a).localeCompare(modelTitle(b), undefined, {
      sensitivity: "base",
    });
  return matches.sort((a, b) => {
    if (sort === "size") return b.size - a.size || byName(a, b);
    if (sort === "recent") return b.modified - a.modified || byName(a, b);
    // Never-used models sort last.
    if (sort === "used") {
      return (b.lastUsed ?? -1) - (a.lastUsed ?? -1) || byName(a, b);
    }
    return byName(a, b);
  });
}

export function totalSize(models: readonly { size: number }[]): number {
  return models.reduce((sum, model) => sum + model.size, 0);
}

/** 131072 tokens as "128K", the way model cards write it. */
export function formatContext(tokens: number): string {
  if (tokens >= 1024 && tokens % 1024 === 0) return `${tokens / 1024}K`;
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}K`;
  return String(tokens);
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 86400],
  ["month", 30 * 86400],
  ["week", 7 * 86400],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

/** "3 days ago", from seconds since 1970. */
export function formatAge(seconds: number, nowMs: number): string {
  const elapsed = Math.max(0, nowMs / 1000 - seconds);
  const format = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, size] of UNITS) {
    if (elapsed >= size)
      return format.format(-Math.floor(elapsed / size), unit);
  }
  return "just now";
}

const DAY_MS = 86_400_000;

/**
 * The later of when the server last loaded the model and when its files last
 * changed (seconds to ms), so a fresh download or a model from before usage
 * tracking is never counted as long unused.
 */
function lastActivity(model: LocalModel): number {
  return Math.max(model.lastUsed ?? 0, model.modified * 1000);
}

export type Cleanup = { models: LocalModel[]; totalBytes: number };

/**
 * Models not used for `days` days (never used counts), largest first.
 * Loaded models are left out.
 */
export function cleanupCandidates(
  models: readonly LocalModel[],
  nowMs: number,
  days = 30,
  loadedIds: ReadonlySet<string> = new Set(),
): Cleanup {
  const cutoff = nowMs - days * DAY_MS;
  const picked = models
    .filter((m) => !loadedIds.has(m.id) && lastActivity(m) < cutoff)
    .sort((a, b) => b.size - a.size);
  return {
    models: picked,
    totalBytes: picked.reduce((sum, m) => sum + m.size, 0),
  };
}

function dayNumber(ms: number): number {
  const d = new Date(ms);
  return Math.floor(
    Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS,
  );
}

/** "Never", "Today", "Yesterday" or "N days ago", by calendar day. */
export function formatLastUsed(ms: number | null, nowMs: number): string {
  if (ms === null) return "Never";
  const days = dayNumber(nowMs) - dayNumber(ms);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return `${days} days ago`;
}
