import { create } from "zustand";
import type { Section } from "@/domain/sections";

export { isSection, SECTIONS, type Section } from "@/domain/sections";

type LayoutState = {
  section: Section;
  showSection: (section: Section) => void;
};

export const useLayout = create<LayoutState>()((set) => ({
  section: "home",
  showSection: (section) => set({ section }),
}));
