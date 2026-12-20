import type { RepoFile } from "./downloads";
import { parseFile } from "./downloads";
import { integer, ParseError, record, string } from "./parse";

/** Mirrors `ModelUpdates` in `src-tauri/src/updates.rs`. */
export type ModelUpdate = {
  modelId: string;
  repo: string;
  files: RepoFile[];
  totalSize: number;
  /** ISO 8601. */
  lastModified?: string;
};

export type ModelUpdates = {
  /** ms since 1970; null before the first check. */
  checkedAt: number | null;
  updates: ModelUpdate[];
};

function parseUpdate(value: unknown): ModelUpdate {
  const r = record(value, "A model update");
  if (!Array.isArray(r.files))
    throw new ParseError("The updated files are not a list.");
  const update: ModelUpdate = {
    modelId: string(r.modelId, "A model id"),
    repo: string(r.repo, "A repository name"),
    files: r.files.map(parseFile),
    totalSize: integer(r.totalSize, "A total size"),
  };
  if (r.lastModified != null)
    update.lastModified = string(r.lastModified, "A date");
  return update;
}

export function parseModelUpdates(value: unknown): ModelUpdates {
  const r = record(value, "The model updates");
  if (!Array.isArray(r.updates))
    throw new ParseError("The updates are not a list.");
  return {
    checkedAt:
      r.checkedAt == null ? null : integer(r.checkedAt, "The check time"),
    updates: r.updates.map(parseUpdate),
  };
}

export function updateFor(
  updates: ModelUpdates | undefined,
  modelId: string,
): ModelUpdate | null {
  return updates?.updates.find((u) => u.modelId === modelId) ?? null;
}

/** "14 Dec 2026" from an ISO date, or null if there is none or it is unreadable. */
export function formatUpdateDate(iso: string | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

/** The result of a manual check, in a few words. */
export function checkSummary(count: number): string {
  if (count === 0) return "Every model is up to date.";
  return count === 1
    ? "1 model has an update."
    : `${count} models have updates.`;
}
