import type { Section, ServerTab } from "./sections";

export type ShortcutAction =
  | { kind: "go"; section: Section }
  | { kind: "toggleMode" }
  | { kind: "logs" }
  | { kind: "startServer" }
  | { kind: "stopServer" };

export type KeyPress = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
};

/** Keys as written in the UI. "Mod" is Cmd on macOS and Ctrl elsewhere. */
export const SHORTCUTS = {
  home: ["Mod", "1"],
  models: ["Mod", "2"],
  discover: ["Mod", "3"],
  downloads: ["Mod", "4"],
  server: ["Mod", "5"],
  playground: ["Mod", "6"],
  settings: ["Mod", ","],
  toggleMode: ["Mod", "Shift", "L"],
  logs: ["Mod", "J"],
  startServer: ["Mod", "Enter"],
  stopServer: ["Mod", "."],
} as const;

const SECTION_KEYS: Record<string, Section> = {
  "1": "home",
  "2": "models",
  "3": "discover",
  "4": "downloads",
  "5": "server",
  "6": "playground",
  ",": "settings",
};

/**
 * Maps a key press to an app action. Only the platform's own modifier counts,
 * so Ctrl+1 on macOS is left to the system.
 */
export function matchShortcut(
  press: KeyPress,
  isMac: boolean,
): ShortcutAction | null {
  const mod = isMac ? press.metaKey : press.ctrlKey;
  const otherMod = isMac ? press.ctrlKey : press.metaKey;
  if (!mod || otherMod || press.altKey) return null;

  if (press.shiftKey) {
    return press.key.toLowerCase() === "l" ? { kind: "toggleMode" } : null;
  }
  if (press.key.toLowerCase() === "j") return { kind: "logs" };
  if (press.key === "Enter") return { kind: "startServer" };
  if (press.key === ".") return { kind: "stopServer" };
  const section = SECTION_KEYS[press.key];
  return section ? { kind: "go", section } : null;
}

/**
 * What Mod J does here: on the Server page it shows or hides the log panel;
 * elsewhere it opens the log inspector. On the Logs tab there is no panel to
 * toggle, so it does nothing.
 */
export function logsShortcutEffect(
  section: Section,
  tab: ServerTab,
): "toggle-panel" | "open-inspector" | "none" {
  if (section !== "server") return "open-inspector";
  return tab === "logs" ? "none" : "toggle-panel";
}

const MAC_SYMBOLS: Record<string, string> = { Mod: "⌘", Shift: "⇧" };

/** Writes a shortcut the way each platform does: "⌘⇧L" or "Ctrl Shift L". */
export function formatShortcut(
  keys: readonly string[],
  isMac: boolean,
): string {
  if (isMac) return keys.map((key) => MAC_SYMBOLS[key] ?? key).join("");
  return keys.map((key) => (key === "Mod" ? "Ctrl" : key)).join(" ");
}
