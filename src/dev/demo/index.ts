import { installIpc } from "./ipc";
import { SCENES } from "./scenes";

/**
 * Turns on the demo when the address has `?demo=<scene>`: a pretend Tauri
 * backend with invented data, for screenshots (`bun run screenshots`).
 * Returns what to run once the app has started, or null for a normal start.
 */
export function installDemo(): (() => Promise<void> | void) | null {
  const name = new URLSearchParams(window.location.search).get("demo");
  if (name === null) return null;
  const scene = SCENES[name];
  if (!scene) {
    console.warn(`[demo] There is no scene called "${name}".`);
    return null;
  }
  // Same look as the website: dark, Harbor, Ember.
  localStorage.setItem(
    "dockyard.appearance",
    JSON.stringify({
      state: { mode: "dark", accent: "ember", palette: "harbor" },
      version: 2,
    }),
  );
  installIpc(scene.window ?? "main");
  return scene.run;
}
