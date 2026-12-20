import type { RequestStats, RequestTiming } from "./server";

/** Filter value that keeps every request. */
export const ALL_MODELS = "__all__";

/** Key for requests the log could not attribute to a model (single mode). */
export const SERVED_MODEL = "__served__";

export function modelKey(model: string | null): string {
  return model ?? SERVED_MODEL;
}

/** Requests of one model, or all of them; order is kept. */
export function filterRequests(
  requests: readonly RequestTiming[],
  key: string,
): RequestTiming[] {
  if (key === ALL_MODELS) return [...requests];
  return requests.filter((request) => modelKey(request.model) === key);
}

/** The name to show for a request's model. */
export function requestModelName(
  model: string | null,
  servedName: string | null,
): string {
  return model ?? servedName ?? "Served model";
}

/** The model that answered most requests, or null with no requests. */
export function busiestModel(
  stats: RequestStats,
  servedName: string | null,
): { name: string; count: number } | null {
  const top = stats.byModel[0];
  if (!top) return null;
  return { name: requestModelName(top.model, servedName), count: top.count };
}

/** Models with requests, busiest first, for the filter's choices. */
export function requestModelChoices(
  stats: RequestStats,
  servedName: string | null,
): { key: string; name: string; count: number }[] {
  return stats.byModel.map(({ model, count }) => ({
    key: modelKey(model),
    name: requestModelName(model, servedName),
    count,
  }));
}

/** 1 234 567 as "1.2M", 12 345 as "12.3k", small numbers as they are. */
export function compactCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 10_000) return `${(value / 1000).toFixed(1)}k`;
  return value.toLocaleString("en");
}

/** A request's duration: "850 ms", "4.2 s", "1m 05s". */
export function formatRequestDuration(ms: number): string {
  if (ms <= 0) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
}

/** Generation speed, or a dash when nothing was generated. */
export function formatSpeed(tokensPerSecond: number): string {
  return tokensPerSecond > 0 ? tokensPerSecond.toFixed(1) : "—";
}

/** The first `shown` rows, and how many are left to reveal. */
export function pageOf<T>(
  rows: readonly T[],
  shown: number,
): { visible: readonly T[]; remaining: number } {
  return {
    visible: rows.slice(0, shown),
    remaining: Math.max(0, rows.length - shown),
  };
}

/** A stable row key; task numbers repeat across models and runs. */
export function requestKey(request: RequestTiming): string {
  return `${request.model ?? ""}:${request.task}:${request.atMs}`;
}
