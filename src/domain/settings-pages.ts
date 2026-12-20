export const SETTINGS_PAGES = [
  "general",
  "appearance",
  "storage",
  "engine",
  "about",
] as const;
export type SettingsPage = (typeof SETTINGS_PAGES)[number];

export const SETTINGS_PAGE_LABELS: Record<SettingsPage, string> = {
  general: "General",
  appearance: "Appearance",
  storage: "Storage",
  engine: "Engine",
  about: "About",
};

/** The page after moving `step` rows, stopping at the ends. */
export function movePage(from: SettingsPage, step: number): SettingsPage {
  const at = SETTINGS_PAGES.indexOf(from) + step;
  const next =
    SETTINGS_PAGES[Math.max(0, Math.min(SETTINGS_PAGES.length - 1, at))];
  return next ?? from;
}
