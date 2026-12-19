import { openUrl } from "@tauri-apps/plugin-opener";
import { hasNativeWindow } from "./window";

/** Opens a web page in the person's browser, never inside Dockyard. */
export function openExternal(url: string): Promise<void> {
  if (!hasNativeWindow) {
    window.open(url, "_blank", "noopener");
    return Promise.resolve();
  }
  return openUrl(url);
}
