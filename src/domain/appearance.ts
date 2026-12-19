export const MODES = ["light", "dark", "system"] as const;
export type Mode = (typeof MODES)[number];

export const ACCENTS = ["amber", "indigo", "teal", "rose", "graphite"] as const;
export type Accent = (typeof ACCENTS)[number];

export const ACCENT_LABELS: Record<Accent, string> = {
  amber: "Amber",
  indigo: "Indigo",
  teal: "Teal",
  rose: "Rose",
  graphite: "Graphite",
};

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
