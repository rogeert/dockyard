import { create } from "zustand";

export const SECTIONS = ["browse", "library", "server", "settings"] as const;
export type Section = (typeof SECTIONS)[number];

type LayoutState = {
  section: Section;
  showSection: (section: Section) => void;
};

export const useLayout = create<LayoutState>()((set) => ({
  section: "browse",
  showSection: (section) => set({ section }),
}));

export function isSection(value: unknown): value is Section {
  return typeof value === "string" && SECTIONS.some((s) => s === value);
}
