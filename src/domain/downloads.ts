import { parseQuantisation, parseShard } from "./gguf-name";
import { integer, ParseError, record, string } from "./parse";

/** Mirrors `src-tauri/src/downloads/`. */
export type RepoFile = { path: string; size: number; sha256: string };
/** What Hugging Face says about a repository, for Discover. */
export type RepoAbout = {
  downloads: number;
  likes: number;
  /** ISO 8601. */
  lastModified: string | null;
  licence: string | null;
  pipeline: string | null;
  parameters: number | null;
  architecture: string | null;
  contextLength: number | null;
  /** Whether it has a vision projector (mmproj) file. */
  hasProjector: boolean;
};
export type RepoInfo = {
  repo: string;
  gated: boolean;
  files: RepoFile[];
  about: RepoAbout;
};
export const SEARCH_SORTS = ["downloads", "newest", "likes"] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];
export type SearchHit = {
  repo: string;
  downloads: number;
  likes: number;
  pipeline: string | null;
  /** ISO 8601. */
  createdAt: string | null;
  licence: string | null;
};
export type Recommended = {
  repo: string;
  name: string;
  summary: string;
  licence: string;
  tags: string[];
};

export type DownloadState =
  | { state: "queued" }
  | { state: "running"; received: number; bytesPerSecond: number }
  | { state: "paused"; received: number }
  | { state: "verifying" }
  | { state: "done" }
  | { state: "failed"; message: string; received: number }
  | { state: "cancelled"; received: number };

export type DownloadInfo = {
  id: number;
  repo: string;
  file: string;
  folder: string;
  files: RepoFile[];
  total: number;
  state: DownloadState;
};

function list(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) throw new ParseError(`${what} is not a list.`);
  return value;
}

function parseFile(value: unknown): RepoFile {
  const r = record(value, "A repository file");
  return {
    path: string(r.path, "A file path"),
    size: integer(r.size, "A file size"),
    sha256: string(r.sha256, "A checksum"),
  };
}

function optionalString(value: unknown, what: string): string | null {
  return value == null ? null : string(value, what);
}

function optionalInteger(value: unknown, what: string): number | null {
  return value == null ? null : integer(value, what);
}

function parseAbout(value: unknown): RepoAbout {
  const r = record(value, "The repository details");
  if (typeof r.hasProjector !== "boolean") {
    throw new ParseError("Whether the model reads images is missing.");
  }
  return {
    downloads: integer(r.downloads, "A download count"),
    likes: integer(r.likes, "A like count"),
    lastModified: optionalString(r.lastModified, "A date"),
    licence: optionalString(r.licence, "A licence"),
    pipeline: optionalString(r.pipeline, "A task"),
    parameters: optionalInteger(r.parameters, "A parameter count"),
    architecture: optionalString(r.architecture, "An architecture"),
    contextLength: optionalInteger(r.contextLength, "A context length"),
    hasProjector: r.hasProjector,
  };
}

export function parseRepoInfo(value: unknown): RepoInfo {
  const r = record(value, "The repository");
  if (typeof r.gated !== "boolean") throw new ParseError("Gated is missing.");
  return {
    repo: string(r.repo, "The repository name"),
    gated: r.gated,
    files: list(r.files, "The files").map(parseFile),
    about: parseAbout(r.about),
  };
}

export function parseSearchHits(value: unknown): SearchHit[] {
  return list(value, "The search results").map((item) => {
    const r = record(item, "A search result");
    return {
      repo: string(r.repo, "A repository name"),
      downloads: integer(r.downloads, "A download count"),
      likes: integer(r.likes, "A like count"),
      pipeline: optionalString(r.pipeline, "A task"),
      createdAt: optionalString(r.createdAt, "A date"),
      licence: optionalString(r.licence, "A licence"),
    };
  });
}

export function parseRecommended(value: unknown): Recommended[] {
  return list(value, "The recommended models").map((item) => {
    const r = record(item, "A recommended model");
    return {
      repo: string(r.repo, "A repository name"),
      name: string(r.name, "A model name"),
      summary: string(r.summary, "A summary"),
      licence: string(r.licence, "A licence"),
      tags: list(r.tags, "The tags").map((tag) => string(tag, "A tag")),
    };
  });
}

function parseState(value: unknown): DownloadState {
  const r = record(value, "A download state");
  switch (r.state) {
    case "queued":
    case "verifying":
    case "done":
      return { state: r.state };
    case "running":
      return {
        state: "running",
        received: integer(r.received, "Bytes received"),
        bytesPerSecond: integer(r.bytesPerSecond, "The speed"),
      };
    case "paused":
    case "cancelled":
      return {
        state: r.state,
        received: integer(r.received, "Bytes received"),
      };
    case "failed":
      return {
        state: "failed",
        message: string(r.message, "The failure"),
        received: integer(r.received, "Bytes received"),
      };
    default:
      throw new ParseError("A download state is not one Dockyard knows.");
  }
}

export function parseDownloads(value: unknown): DownloadInfo[] {
  return list(value, "The downloads").map((item) => {
    const r = record(item, "A download");
    return {
      id: integer(r.id, "A download id"),
      repo: string(r.repo, "A repository name"),
      file: string(r.file, "A file name"),
      folder: string(r.folder, "A folder"),
      files: list(r.files, "The files").map(parseFile),
      total: integer(r.total, "A total size"),
      state: parseState(r.state),
    };
  });
}

export function parseDownloadEvent(value: unknown): DownloadInfo[] {
  const r = record(value, "A download event");
  if (r.kind !== "snapshot") throw new ParseError("Unknown download event.");
  return parseDownloads(r.downloads);
}

/** One choice of size for a model: a single file or a set of shards. */
export type QuantOption = {
  key: string;
  label: string;
  files: RepoFile[];
  size: number;
  /** False when a split set is missing parts on Hugging Face. */
  complete: boolean;
};

function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** Groups a repository's files into the sizes a person can pick, smallest first. */
export function quantOptions(files: readonly RepoFile[]): QuantOption[] {
  const groups = new Map<string, { files: RepoFile[]; total: number | null }>();
  for (const file of files) {
    const name = baseName(file.path);
    const shard = parseShard(name);
    const folder = file.path.slice(0, file.path.length - name.length);
    const key = shard ? `${folder}${shard.stem}` : file.path;
    const group = groups.get(key) ?? { files: [], total: shard?.total ?? null };
    group.files.push(file);
    groups.set(key, group);
  }
  return [...groups.entries()]
    .map(([key, group]) => {
      const sorted = [...group.files].sort((a, b) =>
        a.path.localeCompare(b.path),
      );
      const first = sorted[0];
      const label =
        (first && parseQuantisation(baseName(first.path))) ??
        baseName(key).replace(/\.gguf$/i, "");
      return {
        key,
        label,
        files: sorted,
        size: sorted.reduce((sum, f) => sum + f.size, 0),
        complete: group.total === null || sorted.length === group.total,
      };
    })
    .sort((a, b) => a.size - b.size);
}

/** The usual first pick: Q4_K_M, else the smallest 4-bit, else the middle size. */
export function defaultQuant(
  options: readonly QuantOption[],
): QuantOption | null {
  const usable = options.filter((o) => o.complete);
  return (
    usable.find((o) => o.label.toUpperCase() === "Q4_K_M") ??
    usable.find((o) => /Q4/i.test(o.label)) ??
    usable[Math.floor(usable.length / 2)] ??
    null
  );
}

export function receivedBytes(state: DownloadState, total: number): number {
  switch (state.state) {
    case "running":
    case "paused":
    case "failed":
    case "cancelled":
      return state.received;
    case "verifying":
    case "done":
      return total;
    case "queued":
      return 0;
  }
}

export function isActive(state: DownloadState): boolean {
  return (
    state.state === "queued" ||
    state.state === "running" ||
    state.state === "verifying"
  );
}

/** "about 3 min left", from a running download's speed. */
export function timeLeft(download: DownloadInfo): string | null {
  if (download.state.state !== "running" || download.state.bytesPerSecond <= 0)
    return null;
  const seconds =
    (download.total - download.state.received) / download.state.bytesPerSecond;
  if (seconds < 60) return "less than a minute left";
  if (seconds < 3600) return `about ${Math.round(seconds / 60)} min left`;
  return `about ${(seconds / 3600).toFixed(1)} h left`;
}

/** The download for a repository's chosen files, if one is listed. */
export function downloadFor(
  downloads: readonly DownloadInfo[],
  repo: string,
  option: QuantOption,
): DownloadInfo | null {
  const first = option.files[0];
  if (!first) return null;
  // Keyed by the full path: quant folders often reuse the same file name.
  return (
    downloads.find((d) => d.repo === repo && d.files[0]?.path === first.path) ??
    null
  );
}

/** A benchmark result published on Hugging Face; most are unverified. */
export type ReportedScore = {
  benchmark: string;
  task: string | null;
  value: number;
  verified: boolean;
  source: string | null;
};

/** Mirrors `ModelScores` in `src-tauri/src/downloads/hf.rs`. */
export type ModelScores = { model: string; scores: ReportedScore[] };

export function parseModelScores(value: unknown): ModelScores {
  const r = record(value, "The reported scores");
  return {
    model: string(r.model, "The model"),
    scores: list(r.scores, "The scores").map((item) => {
      const s = record(item, "A score");
      if (typeof s.value !== "number" || !Number.isFinite(s.value)) {
        throw new ParseError("A score is not a number.");
      }
      if (typeof s.verified !== "boolean") {
        throw new ParseError("Whether a score is verified is missing.");
      }
      return {
        benchmark: string(s.benchmark, "A benchmark"),
        task: optionalString(s.task, "A task"),
        value: s.value,
        verified: s.verified,
        source: optionalString(s.source, "A source"),
      };
    }),
  };
}
