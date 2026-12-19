export const SECTIONS = ["home", "models", "discover", "settings"] as const;
export type Section = (typeof SECTIONS)[number];

export function isSection(value: unknown): value is Section {
  return SECTIONS.some((section) => section === value);
}
