import { isTauri } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";

export type { Update };

/** Only an installed app can update itself. */
export const canUpdate = isTauri() && !import.meta.env.DEV;

/** Asks the latest GitHub release for a newer version; null when current. */
export function checkForUpdate(): Promise<Update | null> {
  return check({ timeout: 20_000 });
}

export function restartApp(): Promise<void> {
  return relaunch();
}
