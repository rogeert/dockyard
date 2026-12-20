import { describe, expect, it } from "vitest";
import { isAccent, isMode, resolveMode, toggledMode } from "./appearance";
import { isSection } from "./sections";
import {
  formatShortcut,
  logsShortcutEffect,
  matchShortcut,
  SHORTCUTS,
} from "./shortcuts";

const press = (key: string, mods: Partial<Record<string, boolean>> = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe("appearance", () => {
  it("resolves the system mode", () => {
    expect(resolveMode("system", true)).toBe("dark");
    expect(resolveMode("system", false)).toBe("light");
    expect(resolveMode("light", true)).toBe("light");
  });

  it("toggles from what is shown", () => {
    expect(toggledMode("dark")).toBe("light");
    expect(toggledMode("light")).toBe("dark");
  });

  it("recognises known values only", () => {
    expect(isMode("system")).toBe(true);
    expect(isMode("sepia")).toBe(false);
    expect(isAccent("moss")).toBe(true);
    expect(isAccent("harbour")).toBe(false);
    expect(isSection("home")).toBe(true);
    expect(isSection("server")).toBe(true);
    expect(isSection("chat")).toBe(false);
  });
});

describe("shortcuts", () => {
  it("uses Ctrl off macOS and Cmd on macOS", () => {
    expect(matchShortcut(press("2", { ctrlKey: true }), false)).toEqual({
      kind: "go",
      section: "models",
    });
    expect(matchShortcut(press("2", { ctrlKey: true }), true)).toBeNull();
    expect(matchShortcut(press(",", { metaKey: true }), true)).toEqual({
      kind: "go",
      section: "settings",
    });
  });

  it("toggles the mode with Shift L", () => {
    expect(
      matchShortcut(press("L", { ctrlKey: true, shiftKey: true }), false),
    ).toEqual({ kind: "toggleMode" });
  });

  it("ignores other keys and extra modifiers", () => {
    expect(matchShortcut(press("1"), false)).toBeNull();
    expect(matchShortcut(press("9", { ctrlKey: true }), false)).toBeNull();
    expect(
      matchShortcut(press("1", { ctrlKey: true, altKey: true }), false),
    ).toBeNull();
  });

  it("ignores AltGr, which Windows reports as Ctrl and Alt", () => {
    expect(
      matchShortcut(press(",", { ctrlKey: true, altKey: true }), false),
    ).toBeNull();
  });

  it("toggles the mode with Cmd Shift L on macOS", () => {
    expect(
      matchShortcut(press("l", { metaKey: true, shiftKey: true }), true),
    ).toEqual({ kind: "toggleMode" });
    expect(
      matchShortcut(press("!", { metaKey: true, shiftKey: true }), true),
    ).toBeNull();
  });

  it("opens the server log with J, and starts and stops the server", () => {
    expect(matchShortcut(press("j", { ctrlKey: true }), false)).toEqual({
      kind: "logs",
    });
    expect(matchShortcut(press("Enter", { ctrlKey: true }), false)).toEqual({
      kind: "startServer",
    });
    expect(matchShortcut(press(".", { ctrlKey: true }), false)).toEqual({
      kind: "stopServer",
    });
    expect(matchShortcut(press("5", { ctrlKey: true }), false)).toEqual({
      kind: "go",
      section: "server",
    });
    expect(matchShortcut(press("6", { ctrlKey: true }), false)).toEqual({
      kind: "go",
      section: "playground",
    });
  });

  it("formats per platform", () => {
    expect(formatShortcut(SHORTCUTS.toggleMode, true)).toBe("⌘⇧L");
    expect(formatShortcut(SHORTCUTS.toggleMode, false)).toBe("Ctrl Shift L");
    expect(formatShortcut(SHORTCUTS.home, false)).toBe("Ctrl 1");
  });
});

describe("logsShortcutEffect", () => {
  it("toggles the panel on the Server page, except on the Logs tab", () => {
    expect(logsShortcutEffect("server", "overview")).toBe("toggle-panel");
    expect(logsShortcutEffect("server", "logs")).toBe("none");
    expect(logsShortcutEffect("home", "overview")).toBe("open-inspector");
  });
});
