import { create } from "zustand";
import type { Section } from "@/domain/sections";

export { isSection, SECTIONS, type Section } from "@/domain/sections";

type LayoutState = {
  section: Section;
  showSection: (section: Section) => void;
  /** Whether the server dock is open to show the log. */
  logOpen: boolean;
  toggleLog: () => void;
};

export const useLayout = create<LayoutState>()((set) => ({
  section: "home",
  showSection: (section) => set({ section }),
  logOpen: false,
  toggleLog: () => set((state) => ({ logOpen: !state.logOpen })),
}));
