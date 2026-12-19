import type { KeyPress } from "./shortcuts";

/** Keys as written in Discover's buttons and tooltips. */
export const DISCOVER_KEYS = {
  compare: ["Mod", "E"],
  search: ["/"],
  addToCompare: ["C"],
  download: ["Enter"],
} as const;

/**
 * Ctrl+E (Cmd+E on macOS) opens or closes the compare view. Not M: Cmd+M
 * minimises the window on macOS.
 */
export function isCompareKey(press: KeyPress, isMac: boolean): boolean {
  const mod = isMac ? press.metaKey : press.ctrlKey;
  const other = isMac ? press.ctrlKey : press.metaKey;
  return (
    mod &&
    !other &&
    !press.altKey &&
    !press.shiftKey &&
    press.key.toLowerCase() === "e"
  );
}

/** A bare "/" focuses the search field, unless the person is already typing. */
export function isSearchKey(press: KeyPress, typing: boolean): boolean {
  return (
    !typing &&
    press.key === "/" &&
    !press.ctrlKey &&
    !press.metaKey &&
    !press.altKey
  );
}
