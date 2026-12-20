import { formatBytes } from "./bytes";
import {
  type DownloadInfo,
  isActive,
  receivedBytes,
  timeLeft,
} from "./downloads";
import { parseQuantisation } from "./gguf-name";

export type DownloadTone =
  "default" | "muted" | "warning" | "danger" | "success";
export type DownloadIconKind =
  "download" | "pause" | "waiting" | "verifying" | "failed" | "done";
export type DownloadActionKind =
  "pause" | "resume" | "retry" | "cancel" | "remove" | "open";

export type DownloadView = {
  name: string;
  quant: string | null;
  file: string;
  percent: number;
  status: string;
  detail: string;
  tone: DownloadTone;
  icon: DownloadIconKind;
  actions: DownloadActionKind[];
};

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** "unsloth/Qwen3-8B-GGUF" shown as "Qwen3-8B". */
export function repoTitle(repo: string): string {
  const tail = repo.slice(repo.lastIndexOf("/") + 1);
  return tail.replace(/[-_.]gguf$/i, "") || tail;
}

/** Everything a row shows for one download, derived in one place. */
export function describeDownload(download: DownloadInfo): DownloadView {
  const file = baseName(download.file);
  const received = receivedBytes(download.state, download.total);
  const percent =
    download.total > 0
      ? Math.min(100, Math.floor((received / download.total) * 100))
      : 0;
  const of = `${formatBytes(received)} of ${formatBytes(download.total)}`;
  const base = {
    name: repoTitle(download.repo),
    quant: parseQuantisation(file),
    file,
    percent,
  };
  switch (download.state.state) {
    case "queued":
      return {
        ...base,
        status: "Waiting",
        detail: `${formatBytes(download.total)} · starts when a slot is free`,
        tone: "muted",
        icon: "waiting",
        actions: ["cancel"],
      };
    case "running": {
      const speed =
        download.state.bytesPerSecond > 0
          ? `${formatBytes(download.state.bytesPerSecond)}/s`
          : null;
      const left = timeLeft(download);
      return {
        ...base,
        status: `${percent}%`,
        detail: [of, speed ?? "Starting", left].filter(Boolean).join(" · "),
        tone: "default",
        icon: "download",
        actions: ["pause", "cancel"],
      };
    }
    case "paused":
      return {
        ...base,
        status: `Paused at ${percent}%`,
        detail: of,
        tone: "muted",
        icon: "pause",
        actions: ["resume", "cancel"],
      };
    case "verifying":
      return {
        ...base,
        status: "Checking SHA-256…",
        detail: `${formatBytes(download.total)} downloaded`,
        tone: "warning",
        icon: "verifying",
        actions: [],
      };
    case "done":
      return {
        ...base,
        status: "Verified",
        detail: `${formatBytes(download.total)} · added to Models`,
        tone: "success",
        icon: "done",
        actions: ["open", "remove"],
      };
    case "failed":
      return {
        ...base,
        status: "Failed",
        detail: download.state.message,
        tone: "danger",
        icon: "failed",
        actions: ["retry", "remove"],
      };
    case "cancelled":
      return {
        ...base,
        status: `Cancelled at ${percent}%`,
        detail: `${of} · the partial file is kept so you can resume`,
        tone: "muted",
        icon: "pause",
        actions: ["resume", "remove"],
      };
  }
}

/** "2 in progress · 1 finished", or "" for an empty list. */
export function downloadsSummary(downloads: readonly DownloadInfo[]): string {
  if (downloads.length === 0) return "";
  const going = downloads.filter((d) => isActive(d.state)).length;
  const done = downloads.filter((d) => d.state.state === "done").length;
  return `${going} in progress · ${done} finished`;
}

/** Whether the bulk button pauses what runs, or resumes what is paused. */
export function bulkAction(
  downloads: readonly DownloadInfo[],
): { kind: "pause" | "resume"; ids: number[] } | null {
  const running = downloads.filter(
    (d) => d.state.state === "running" || d.state.state === "queued",
  );
  if (running.length > 0)
    return { kind: "pause", ids: running.map((d) => d.id) };
  const paused = downloads.filter((d) => d.state.state === "paused");
  if (paused.length > 0)
    return { kind: "resume", ids: paused.map((d) => d.id) };
  return null;
}

/** Downloads that are over and can be cleared from the list. */
export function finishedIds(downloads: readonly DownloadInfo[]): number[] {
  return downloads
    .filter((d) => d.state.state === "done" || d.state.state === "failed")
    .map((d) => d.id);
}

/** The scanned model a finished download became, matched by file name. */
export function modelIdForDownload(
  models: readonly { id: string; files: readonly { path: string }[] }[],
  download: DownloadInfo,
): string | null {
  const file = baseName(download.file);
  return (
    models.find((m) => m.files.some((f) => baseName(f.path) === file))?.id ??
    null
  );
}

/**
 * Where a waiting download stands, counting the running ones as the front of
 * the line: "Next", then "3rd", "4th".
 */
export function queueLabel(position: number | null): string {
  if (position === null || position < 1) return "Waiting";
  if (position === 1) return "Next";
  const place = position + 1;
  const tens = place % 100;
  if (tens >= 11 && tens <= 13) return `${place}th`;
  switch (place % 10) {
    case 1:
      return `${place}st`;
    case 2:
      return `${place}nd`;
    case 3:
      return `${place}rd`;
    default:
      return `${place}th`;
  }
}

/** The waiting downloads in line order, for the move buttons' limits. */
export function queuedIds(downloads: readonly DownloadInfo[]): number[] {
  return downloads
    .filter((d) => d.state.state === "queued")
    .sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0))
    .map((d) => d.id);
}
