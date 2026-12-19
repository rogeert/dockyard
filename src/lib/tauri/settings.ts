import { open } from "@tauri-apps/plugin-dialog";
import { parseSettings, type Settings } from "@/domain/settings";
import { call } from "./invoke";

export function getSettings(): Promise<Settings> {
  return call("get_settings", parseSettings);
}

/** Creates the models folder if needed and returns the settings as saved,
 * with the folder's canonical path. */
export function updateSettings(settings: Settings): Promise<Settings> {
  return call("update_settings", parseSettings, { settings });
}

/** Opens the system folder picker. Resolves to null when cancelled. */
export function pickFolder(startIn?: string): Promise<string | null> {
  return open({ directory: true, multiple: false, defaultPath: startIn });
}
