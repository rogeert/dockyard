import { isVoid } from "@/domain/models";
import { call } from "./invoke";

export function showMainWindow(): Promise<void> {
  return call("show_main_window", isVoid);
}

export function hideTrayPanel(): Promise<void> {
  return call("hide_tray_panel", isVoid);
}
