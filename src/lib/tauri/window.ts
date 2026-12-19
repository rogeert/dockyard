import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

/** False in a plain browser preview, where there is no window to control. */
export const hasNativeWindow: boolean = isTauri();

export function minimizeWindow(): Promise<void> {
  return hasNativeWindow ? getCurrentWindow().minimize() : Promise.resolve();
}

export function toggleMaximizeWindow(): Promise<void> {
  return hasNativeWindow
    ? getCurrentWindow().toggleMaximize()
    : Promise.resolve();
}

export function closeWindow(): Promise<void> {
  return hasNativeWindow ? getCurrentWindow().close() : Promise.resolve();
}

/**
 * Calls back with whether the window is maximised now and after every
 * resize. Returns a function that stops listening.
 */
export function watchMaximized(
  onChange: (maximized: boolean) => void,
): () => void {
  if (!hasNativeWindow) return () => {};
  const window = getCurrentWindow();
  let stopped = false;
  let unlisten: (() => void) | null = null;
  const report = () => {
    window.isMaximized().then((maximized) => {
      if (!stopped) onChange(maximized);
    });
  };
  report();
  window.onResized(report).then((stop) => {
    if (stopped) stop();
    else unlisten = stop;
  });
  return () => {
    stopped = true;
    unlisten?.();
  };
}
