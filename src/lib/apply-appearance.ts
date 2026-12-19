import type { Accent } from "@/domain/appearance";

/** Puts the mode and accent on <html>, where the tokens in index.css read them. */
export function applyAppearance(shown: "light" | "dark", accent: Accent): void {
  const root = document.documentElement;
  root.classList.toggle("dark", shown === "dark");
  root.dataset.accent = accent;
}
