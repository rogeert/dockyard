/** Small helpers for scenes that must press something the stores cannot reach. */

export const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Polls until `find` returns something, or gives up after `timeoutMs`. */
export async function waitFor<T>(
  find: () => T | null | undefined,
  timeoutMs = 8000,
): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const found = find();
    if (found) return found;
    if (Date.now() > end) throw new Error("The demo scene timed out.");
    await sleep(100);
  }
}

/** The first element of `selector` whose text is exactly `label`. */
export function byText(selector: string, label: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    if (el.textContent?.trim() === label) return el;
  }
  return null;
}

/** A full pointer click, since Base UI listens for pointer events. */
export function press(el: HTMLElement): void {
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
    el.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, view: window }),
    );
  }
  el.click();
}

/** Types into a controlled React input. */
export function typeInto(input: HTMLInputElement, value: string): void {
  const set = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export type Scene = {
  /** The Tauri window the page pretends to be. */
  window?: "main" | "tray";
  run: () => Promise<void> | void;
};
