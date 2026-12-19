import { formatBytes } from "./bytes";
import {
  FIT_LABELS,
  type Fit,
  formatContext,
  formatCount,
  formatParameters,
  formatUpdated,
  GPU_HEADROOM,
  type SizeChoice,
} from "./discover";
import type { QuantOption, RepoInfo, ReportedScore } from "./downloads";

export const MAX_COMPARE = 3;
/** The quantisations most repositories share, so sizes can be set side by side. */
export const COMPARE_QUANTS = ["Q4_K_M", "Q5_K_M", "Q6_K", "Q8_0"] as const;

export type CompareModel = {
  repo: string;
  name: string;
  info: RepoInfo;
  /** The size suggested for this PC, once hardware is known. */
  choice: SizeChoice | null;
  quants: QuantOption[];
};

const GB = 1e9;
const toGb = (bytes: number) => Math.round((bytes / GB) * 100) / 100;

export function shortName(name: string, max = 24): string {
  return name.length <= max ? name : `${name.slice(0, max - 1)}…`;
}

/** Chart colour for a fit; token names only, so both themes follow. */
export const FIT_COLOURS: Record<Fit, string> = {
  gpu: "var(--success)",
  split: "var(--warning)",
  ram: "var(--warning)",
  none: "var(--destructive)",
};

export type NeedPoint = { name: string; need: number; fit: Fit };

/** Memory each model needs, in GB, for the "needed vs your GPU" chart. */
export function needPoints(models: readonly CompareModel[]): NeedPoint[] {
  return models.flatMap((m) =>
    m.choice
      ? [
          {
            name: shortName(m.name),
            need: toGb(m.choice.need.total),
            fit: m.choice.fit,
          },
        ]
      : [],
  );
}

/** The GPU memory left for a model once the driver's share is kept back, in GB. */
export function usableGpuGb(gpuTotal: number): number {
  return toGb(Math.max(0, gpuTotal - GPU_HEADROOM));
}

export type QuantRow = { quant: string } & Record<string, number | string>;

/**
 * File size per common quantisation, one series per model (`m0`, `m1`, ...).
 * Quantisations no model has are left out; a model without one has no bar.
 */
export function quantRows(models: readonly CompareModel[]): QuantRow[] {
  const rows: QuantRow[] = [];
  for (const quant of COMPARE_QUANTS) {
    const row: QuantRow = { quant };
    let any = false;
    models.forEach((m, index) => {
      const option = m.quants.find(
        (o) => o.complete && o.label.toUpperCase() === quant,
      );
      if (option) {
        row[`m${index}`] = toGb(option.size);
        any = true;
      }
    });
    if (any) rows.push(row);
  }
  return rows;
}

export type PopularityPoint = {
  name: string;
  downloads: number;
  likes: number;
};

/** Counts for the log-scale chart; a zero becomes 1 so a log axis can draw it. */
export function popularityPoints(
  models: readonly CompareModel[],
): PopularityPoint[] {
  return models.map((m) => ({
    name: shortName(m.name),
    downloads: Math.max(1, m.info.about.downloads),
    likes: Math.max(1, m.info.about.likes),
  }));
}

export type SpecRow = {
  key: string;
  label: string;
  cells: string[];
  /** Which cells hold the best value of the row. */
  best: boolean[];
  /** False when every model has the same value. */
  differs: boolean;
};

export type SpecContext = {
  nowMs: number;
  /** Set in router mode with models loaded: what they already hold. */
  beside: { loadedBytes: number; gpuTotal: number } | null;
};

const FIT_RANK: Record<Fit, number> = { gpu: 3, split: 2, ram: 2, none: 0 };

function makeRow(
  key: string,
  label: string,
  cells: string[],
  values?: readonly (number | null)[],
): SpecRow {
  const known = values?.filter((v): v is number => v !== null) ?? [];
  const top = known.length ? Math.max(...known) : null;
  const allSame = known.length > 0 && known.every((v) => v === known[0]);
  return {
    key,
    label,
    cells,
    best: cells.map(
      (_, i) =>
        values !== undefined && !allSame && top !== null && values[i] === top,
    ),
    differs: new Set(cells).size > 1,
  };
}

/** The spec table rows; the best value in a row is marked when one stands out. */
export function buildSpecRows(
  models: readonly CompareModel[],
  ctx: SpecContext,
): SpecRow[] {
  const about = (m: CompareModel) => m.info.about;
  const rows = [
    makeRow(
      "parameters",
      "Parameters",
      models.map((m) => formatParameters(about(m).parameters)),
    ),
    makeRow(
      "context",
      "Context",
      models.map((m) => formatContext(about(m).contextLength)),
      models.map((m) => about(m).contextLength),
    ),
    makeRow(
      "licence",
      "Licence",
      models.map((m) => about(m).licence ?? "—"),
    ),
    makeRow(
      "architecture",
      "Architecture",
      models.map((m) => about(m).architecture ?? "—"),
    ),
    makeRow(
      "images",
      "Reads images",
      models.map((m) => (about(m).hasProjector ? "Yes" : "No")),
      models.map((m) => (about(m).hasProjector ? 1 : 0)),
    ),
    makeRow(
      "downloads",
      "Downloads",
      models.map((m) => formatCount(about(m).downloads)),
      models.map((m) => about(m).downloads),
    ),
    makeRow(
      "likes",
      "Likes",
      models.map((m) => formatCount(about(m).likes)),
      models.map((m) => about(m).likes),
    ),
    makeRow(
      "updated",
      "Last updated",
      models.map((m) => formatUpdated(about(m).lastModified, ctx.nowMs)),
      models.map((m) => {
        const t = Date.parse(about(m).lastModified ?? "");
        return Number.isNaN(t) ? null : t;
      }),
    ),
    makeRow(
      "size",
      "Best size for this PC",
      models.map((m) =>
        m.choice
          ? `${m.choice.option.label}, ${formatBytes(m.choice.option.size)}`
          : "—",
      ),
    ),
    makeRow(
      "fit",
      "Fit",
      models.map((m) => (m.choice ? FIT_LABELS[m.choice.fit] : "—")),
      models.map((m) => (m.choice ? FIT_RANK[m.choice.fit] : null)),
    ),
  ];
  const { beside } = ctx;
  if (beside) {
    const fitsBeside = (m: CompareModel) =>
      m.choice
        ? beside.loadedBytes + m.choice.need.total <=
          beside.gpuTotal - GPU_HEADROOM
        : null;
    rows.push(
      makeRow(
        "beside",
        "Fits beside loaded models",
        models.map((m) => {
          const fits = fitsBeside(m);
          return fits === null ? "—" : fits ? "Yes" : "No";
        }),
        models.map((m) => {
          const fits = fitsBeside(m);
          return fits === null ? null : fits ? 1 : 0;
        }),
      ),
    );
  }
  return rows;
}

export type ScoredModel = { name: string; scores: readonly ReportedScore[] };

export type SharedBenchmark = {
  benchmark: string;
  /** One entry per model, null where the model reports no score for it. */
  scores: (ReportedScore | null)[];
};

/**
 * Benchmarks that at least two of the models report. When a model lists one
 * benchmark more than once (different tasks), its highest score is used.
 */
export function sharedBenchmarks(
  models: readonly ScoredModel[],
): SharedBenchmark[] {
  const names = new Set(
    models.flatMap((m) => m.scores.map((s) => s.benchmark)),
  );
  const shared: SharedBenchmark[] = [];
  for (const benchmark of [...names].sort()) {
    const scores = models.map((m) =>
      m.scores
        .filter((s) => s.benchmark === benchmark)
        .reduce<ReportedScore | null>(
          (best, s) => (best === null || s.value > best.value ? s : best),
          null,
        ),
    );
    if (scores.filter((s) => s !== null).length >= 2) {
      shared.push({ benchmark, scores });
    }
  }
  return shared;
}

/** Chart rows for shared benchmarks, one series per model (`m0`, `m1`, ...). */
export function scoreRows(
  shared: readonly SharedBenchmark[],
): Record<string, number | string>[] {
  return shared.map((row) => {
    const out: Record<string, number | string> = { benchmark: row.benchmark };
    row.scores.forEach((score, index) => {
      if (score) out[`m${index}`] = score.value;
    });
    return out;
  });
}
