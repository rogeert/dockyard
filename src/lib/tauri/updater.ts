import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import type { UpdateInfo } from "@/domain/updates";

export type FoundUpdate = { info: UpdateInfo; handle: Update };

/** Asks GitHub Releases for a newer version; null when this one is current. */
export async function checkForUpdate(): Promise<FoundUpdate | null> {
  const update = await check();
  if (!update) return null;
  return {
    info: {
      version: update.version,
      notes: update.body ?? "",
      date: update.date ?? null,
    },
    handle: update,
  };
}

/**
 * Downloads, verifies against the release key and installs. On Windows the
 * installer closes Dockyard itself; elsewhere the caller restarts.
 */
export async function installUpdate(
  found: FoundUpdate,
  onProgress: (received: number, total: number | null) => void,
): Promise<void> {
  let received = 0;
  let total: number | null = null;
  await found.handle.downloadAndInstall((event) => {
    if (event.event === "Started") {
      total = event.data.contentLength ?? null;
      onProgress(0, total);
    } else if (event.event === "Progress") {
      received += event.data.chunkLength;
      onProgress(received, total);
    }
  });
}

export function restartApp(): Promise<void> {
  return relaunch();
}
