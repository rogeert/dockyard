export const MODES = ["light", "dark", "system"] as const;
export type Mode = (typeof MODES)[number];

export const ACCENTS = ["ember", "cobalt", "moss", "signal"] as const;
export type Accent = (typeof ACCENTS)[number];

export const ACCENT_LABELS: Record<Accent, string> = {
  ember: "Ember",
  cobalt: "Cobalt",
  moss: "Moss",
  signal: "Signal",
};

export const PALETTES = ["harbor", "graphite", "slate"] as const;
export type Palette = (typeof PALETTES)[number];

export const PALETTE_LABELS: Record<Palette, string> = {
  harbor: "Harbor",
  graphite: "Graphite",
  slate: "Slate",
};

export function isPalette(value: unknown): value is Palette {
  return PALETTES.some((palette) => palette === value);
}

export const MODE_LABELS: Record<Mode, string> = {
  light: "Light",
  dark: "Dark",
  system: "Match system",
};

export function isMode(value: unknown): value is Mode {
  return MODES.some((mode) => mode === value);
}

export function isAccent(value: unknown): value is Accent {
  return ACCENTS.some((accent) => accent === value);
}

/** The mode actually drawn, once "system" is resolved. */
export function resolveMode(
  mode: Mode,
  systemPrefersDark: boolean,
): "light" | "dark" {
  if (mode === "system") return systemPrefersDark ? "dark" : "light";
  return mode;
}

/** What the one-click toggle switches to from what is on screen now. */
export function toggledMode(shown: "light" | "dark"): Mode {
  return shown === "dark" ? "light" : "dark";
}
