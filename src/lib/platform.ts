/** True on macOS, where shortcuts use Cmd instead of Ctrl. */
export const isMac: boolean =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.userAgent);
