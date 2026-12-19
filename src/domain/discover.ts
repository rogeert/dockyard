import { type QuantOption, quantOptions, type RepoInfo } from "./downloads";
import { formatAge } from "./models";

const GB = 1e9;

export const MODEL_KINDS = ["chat", "code", "vision", "embedding"] as const;
export type ModelKind = (typeof MODEL_KINDS)[number];

export const KIND_LABELS: Record<ModelKind, string> = {
  chat: "Chat",
  code: "Code",
  vision: "Vision",
  embedding: "Embedding",
};

export type KindInput = {
  repo: string;
  pipeline: string | null;
  tags?: readonly string[];
  hasProjector?: boolean;
};

/** What a model is for, read from its task, tags and name. */
export function modelKind(input: KindInput): ModelKind {
  const pipeline = input.pipeline?.toLowerCase() ?? "";
  if (pipeline === "feature-extraction" || pipeline === "sentence-similarity") {
    return "embedding";
  }
  if (pipeline === "image-text-to-text" || input.hasProjector) return "vision";
  const text = `${input.repo} ${(input.tags ?? []).join(" ")}`.toLowerCase();
  if (/(^|[^a-z])(coder?|codestral|starcoder)([^a-z]|$)/.test(text)) {
    return "code";
  }
  return "chat";
}

/** What the PC can hold, in bytes. `gpu` is null without a GPU reading. */
export type Hardware = {
  gpu: number | null;
  ramFree: number;
};

/** Room kept on the GPU for the display and the driver. */
export const GPU_HEADROOM = 0.5 * GB;
/** Size of a vision projector when the repository has one. */
export const PROJECTOR_BYTES = 0.9 * GB;

/**
 * Memory a model needs to run. The context cache is not in the file; as a
 * simple stand-in we assume a flat 10% of the file plus 0.5 GB, which is close
 * to a 4 096 token cache at f16 for common 7 to 30B models. It is an estimate
 * and the UI says so.
 */
export function memoryNeeded(fileBytes: number, withProjector: boolean) {
  const projector = withProjector ? PROJECTOR_BYTES : 0;
  const cache = fileBytes * 0.1 + 0.5 * GB;
  return {
    file: fileBytes,
    projector,
    cache,
    total: fileBytes + projector + cache,
  };
}

export type Fit = "gpu" | "split" | "ram" | "none";

/**
 * Fits the GPU, spills into RAM, or is too large. Without a GPU reading only
 * RAM can be judged, so a fit there is "ram" (not a promise of speed).
 */
export function fitOf(need: number, hw: Hardware): Fit {
  if (hw.gpu === null) return need <= hw.ramFree ? "ram" : "none";
  if (need <= hw.gpu - GPU_HEADROOM) return "gpu";
  if (need <= hw.gpu + hw.ramFree) return "split";
  return "none";
}

export const FIT_LABELS: Record<Fit, string> = {
  gpu: "Fits GPU",
  split: "GPU + RAM",
  ram: "Fits RAM",
  none: "Too large",
};

export type SizeChoice = {
  option: QuantOption;
  need: ReturnType<typeof memoryNeeded>;
  fit: Fit;
};

export function sizeChoices(
  options: readonly QuantOption[],
  hw: Hardware,
  withProjector: boolean,
): SizeChoice[] {
  return options.map((option) => {
    const need = memoryNeeded(option.size, withProjector);
    return { option, need, fit: fitOf(need.total, hw) };
  });
}

/**
 * The option to suggest: the largest (best quality) that fits the GPU, else the
 * largest that fits at all, else the smallest. Incomplete split sets never win.
 */
export function bestChoice(choices: readonly SizeChoice[]): SizeChoice | null {
  const usable = choices.filter((c) => c.option.complete);
  const largest = (list: SizeChoice[]) => list.at(-1) ?? null;
  return (
    largest(usable.filter((c) => c.fit === "gpu")) ??
    largest(usable.filter((c) => c.fit === "ram" || c.fit === "split")) ??
    usable[0] ??
    null
  );
}

/** 1 to 5 from the quantisation's bits per weight. */
export function qualityPips(label: string): number {
  const name = label.toUpperCase().replace(/^UD-/, "");
  if (/^(F32|F16|FP16|BF16)/.test(name)) return 5;
  const bits = /^(?:I?Q|TQ)(\d)/.exec(name)?.[1];
  switch (bits) {
    case "1":
    case "2":
      return 1;
    case "3":
      return 2;
    case "4":
      return 3;
    case "5":
    case "6":
      return 4;
    case "7":
    case "8":
      return 5;
    default:
      // MXFP4 and anything unnamed sit in the middle.
      return 3;
  }
}

/** The author part of "author/name". */
export function repoAuthor(repo: string): string {
  const slash = repo.indexOf("/");
  return slash < 0 ? "" : repo.slice(0, slash);
}

export function repoName(repo: string): string {
  return repo.slice(repo.indexOf("/") + 1);
}

/** Two letters for the avatar tile: "lmstudio-community" gives "LC". */
export function initials(author: string): string {
  const parts = author.split(/[-_.\s]+/).filter(Boolean);
  const [first = "", second = ""] = parts;
  if (second) return (first.charAt(0) + second.charAt(0)).toUpperCase();
  return first.slice(0, 2).toUpperCase() || "?";
}

/** "8.03 B", "135 M". */
export function formatParameters(count: number | null): string {
  if (count === null || count <= 0) return "—";
  if (count >= 1e9) return `${(count / 1e9).toFixed(count >= 1e10 ? 0 : 1)} B`;
  if (count >= 1e6) return `${Math.round(count / 1e6)} M`;
  return count.toLocaleString("en");
}

/** "1.2M", "34k", "980". */
export function formatCount(count: number): string {
  if (count >= 1e6) return `${(count / 1e6).toFixed(count >= 1e7 ? 0 : 1)}M`;
  if (count >= 1e4) return `${Math.round(count / 1e3)}k`;
  if (count >= 1e3) return `${(count / 1e3).toFixed(1)}k`;
  return String(count);
}

/** "32k" for a context of 32 768 tokens. */
export function formatContext(tokens: number | null): string {
  if (tokens === null || tokens <= 0) return "—";
  if (tokens >= 1_000_000) return `${+(tokens / 1_048_576).toFixed(1)}M`;
  return `${Math.round(tokens / 1024)}k`;
}

/** "3 days ago" from an ISO date, or "—". */
export function formatUpdated(iso: string | null, nowMs: number): string {
  if (!iso) return "—";
  const time = Date.parse(iso);
  return Number.isNaN(time) ? "—" : formatAge(time / 1000, nowMs);
}

export type DiscoverFilter = "all" | "fits" | ModelKind;
export type DiscoverSort = "fit" | "downloads" | "newest";

/** One row of the list, with whatever is known so far. */
export type DiscoverItem = {
  repo: string;
  name: string;
  kind: ModelKind;
  downloads: number | null;
  /** ISO date of the last change, or creation for search hits. */
  updated: string | null;
  parameters: number | null;
  likes: number | null;
  /** Context length in tokens, once the repository is loaded. */
  context: number | null;
  /** Quantisation label of the suggested size, such as "Q4_K_M". */
  quant: string | null;
  /** Fit of the suggested size, once the repository's files are known. */
  fit: Fit | null;
  /** Size in bytes of the suggested size. */
  size: number | null;
};

const FIT_RANK: Record<Fit, number> = { gpu: 0, split: 1, ram: 1, none: 2 };

function time(iso: string | null): number {
  const value = iso ? Date.parse(iso) : Number.NaN;
  return Number.isNaN(value) ? 0 : value;
}

/** Filters and orders the list; unknown values sort last. */
export function arrangeItems(
  items: readonly DiscoverItem[],
  filter: DiscoverFilter,
  sort: DiscoverSort,
): DiscoverItem[] {
  const shown = items.filter((item) => {
    if (filter === "all") return true;
    if (filter === "fits") return item.fit === "gpu";
    return item.kind === filter;
  });
  const byDownloads = (a: DiscoverItem, b: DiscoverItem) =>
    (b.downloads ?? -1) - (a.downloads ?? -1);
  const compare = (a: DiscoverItem, b: DiscoverItem): number => {
    if (sort === "downloads") return byDownloads(a, b);
    if (sort === "newest") {
      return time(b.updated) - time(a.updated) || byDownloads(a, b);
    }
    return (
      (a.fit ? FIT_RANK[a.fit] : 3) - (b.fit ? FIT_RANK[b.fit] : 3) ||
      byDownloads(a, b)
    );
  };
  return [...shown].sort(compare);
}

export type ItemSource = {
  repo: string;
  pipeline: string | null;
  tags?: readonly string[];
  downloads?: number;
  likes?: number;
  updated?: string | null;
};

/**
 * One list row from what the list knows, enriched with the repository's
 * details when they are loaded. The projector is not counted: Dockyard does
 * not download it, so the model runs as text only.
 */
export function buildItem(
  source: ItemSource,
  info: RepoInfo | undefined,
  hw: Hardware | null,
): DiscoverItem {
  const best =
    info && hw
      ? bestChoice(sizeChoices(quantOptions(info.files), hw, false))
      : null;
  return {
    repo: source.repo,
    name: repoName(source.repo),
    kind: modelKind({
      repo: source.repo,
      pipeline: info?.about.pipeline ?? source.pipeline,
      tags: source.tags,
      hasProjector: info?.about.hasProjector,
    }),
    downloads: info?.about.downloads ?? source.downloads ?? null,
    updated: info?.about.lastModified ?? source.updated ?? null,
    parameters: info?.about.parameters ?? null,
    likes: info?.about.likes ?? source.likes ?? null,
    context: info?.about.contextLength ?? null,
    quant: best?.option.label ?? null,
    fit: best?.fit ?? null,
    size: best?.option.size ?? null,
  };
}
