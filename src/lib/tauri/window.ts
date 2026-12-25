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

/** This webview window's label: "main" or "tray". */
export function windowLabel(): string {
  return hasNativeWindow ? getCurrentWindow().label : "main";
}

/** Calls back with focus changes of this window. Returns a stop function. */
export function watchFocus(onChange: (focused: boolean) => void): () => void {
  if (!hasNativeWindow) return () => {};
  let stopped = false;
  let unlisten: (() => void) | null = null;
  getCurrentWindow()
    .onFocusChanged(({ payload }) => onChange(payload))
    .then((stop) => {
      if (stopped) stop();
      else unlisten = stop;
    });
  return () => {
    stopped = true;
    unlisten?.();
  };
}

/**
 * Calls back when Rust hides this window to the tray or shows it again.
 * Returns a stop function.
 */
export function watchVisibility(
  onChange: (visible: boolean) => void,
): () => void {
  if (!hasNativeWindow) return () => {};
  let stopped = false;
  let told = false;
  let unlisten: (() => void) | null = null;
  getCurrentWindow()
    .listen<unknown>("window-visibility", ({ payload }) => {
      if (typeof payload === "boolean") {
        told = true;
        onChange(payload);
      }
    })
    .then(async (stop) => {
      if (stopped) {
        stop();
        return;
      }
      unlisten = stop;
      // A start at sign-in leaves the window hidden without an event.
      const visible = await getCurrentWindow().isVisible();
      if (!stopped && !told) onChange(visible);
    })
    .catch(() => {
      // Without an answer the window counts as visible.
    });
  return () => {
    stopped = true;
    unlisten?.();
  };
}

/**
 * Calls back when the tray panel asks the main window to show a section.
 * Returns a stop function.
 */
export function watchNavigate(
  onSection: (section: string) => void,
): () => void {
  if (!hasNativeWindow) return () => {};
  let stopped = false;
  let unlisten: (() => void) | null = null;
  getCurrentWindow()
    .listen<unknown>("navigate", ({ payload }) => {
      if (typeof payload === "string") onSection(payload);
    })
    .then((stop) => {
      if (stopped) stop();
      else unlisten = stop;
    });
  return () => {
    stopped = true;
    unlisten?.();
  };
}
