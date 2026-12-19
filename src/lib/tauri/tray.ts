import { isVoid } from "@/domain/models";
import type { Section } from "@/domain/sections";
import { call } from "./invoke";

/** Brings the main window forward, optionally on one section. */
export function showMainWindow(section?: Section): Promise<void> {
  return call("show_main_window", isVoid, { section: section ?? null });
}

export function hideTrayPanel(): Promise<void> {
  return call("hide_tray_panel", isVoid);
}

/** Quits Dockyard; the server stops with it. */
export function quitApp(): Promise<void> {
  return call("quit_app", isVoid);
}
