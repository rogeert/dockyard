import type { Scene } from "./util";

/**
 * The small panel that opens from the tray icon, at its real width. A browser
 * window cannot be this narrow, so the page is narrowed instead and the
 * screenshot is cropped to the panel.
 */
export const tray: Scene = {
  window: "tray",
  run: () => {
    document.documentElement.style.width = "340px";
    document.documentElement.style.overflow = "hidden";
  },
};
