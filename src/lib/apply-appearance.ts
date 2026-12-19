import type { Accent, Palette } from "@/domain/appearance";

/**
 * Puts the mode, theme and accent on <html>, where the tokens in index.css
 * read them.
 */
export function applyAppearance(
  shown: "light" | "dark",
  accent: Accent,
  palette: Palette,
): void {
  const root = document.documentElement;
  root.classList.toggle("dark", shown === "dark");
  root.dataset.accent = accent;
  root.dataset.palette = palette;
}
