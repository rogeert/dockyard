import {
  type DiscoverItem,
  formatCount,
  formatParameters,
  formatUpdated,
} from "./discover";
import { type DownloadInfo, receivedBytes } from "./downloads";

/** Download state in words, or null when the download is done. */
function downloadText(download: DownloadInfo): string | null {
  const { state } = download;
  switch (state.state) {
    case "done":
      return null;
    case "running": {
      const pct =
        download.total > 0
          ? Math.round(
              (receivedBytes(state, download.total) / download.total) * 100,
            )
          : 0;
      return `Downloading ${pct}%`;
    }
    case "paused":
      return "Download paused";
    case "failed":
      return "Download failed";
    case "cancelled":
      return "Download cancelled";
    case "queued":
    case "verifying":
      return "Download waiting";
  }
}

/** Facts for a list row or card, or its library or download state. */
export function itemNote(
  item: DiscoverItem,
  download: DownloadInfo | undefined,
  owned: boolean,
  nowMs: number,
  withUpdated = true,
): string {
  const inProgress = download ? downloadText(download) : null;
  if (inProgress) return inProgress;
  if (owned || download) return "In your library";
  return [
    item.parameters ? formatParameters(item.parameters) : null,
    item.downloads !== null ? `${formatCount(item.downloads)} downloads` : null,
    withUpdated && item.updated ? formatUpdated(item.updated, nowMs) : null,
  ]
    .filter(Boolean)
    .join(", ");
}

/** Whether an ISO date falls within the last `days` days. */
export function isWithinDays(
  iso: string | null,
  days: number,
  nowMs: number,
): boolean {
  const time = iso ? Date.parse(iso) : Number.NaN;
  return !Number.isNaN(time) && nowMs - time <= days * 86_400_000;
}
