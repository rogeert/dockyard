import { create } from "zustand";
import type { Section, ServerTab } from "@/domain/sections";

export { isSection, SECTIONS, type Section } from "@/domain/sections";

type LayoutState = {
  section: Section;
  showSection: (section: Section) => void;
  serverTab: ServerTab;
  showServerTab: (tab: ServerTab) => void;
  /** Opens the log inspector, optionally on one line. */
  showLogs: (seq?: number) => void;
  /** The log line picked in the inspector, by sequence number. */
  logSelection: number | null;
  selectLogLine: (seq: number | null) => void;
  /** The model picked in Models, so other screens can open it there. */
  modelId: string | null;
  showModel: (id: string) => void;
};

export const useLayout = create<LayoutState>()((set) => ({
  section: "library",
  showSection: (section) => set({ section }),
  serverTab: "overview",
  showServerTab: (serverTab) => set({ serverTab }),
  showLogs: (seq) =>
    set((state) => ({
      section: "server",
      serverTab: "logs",
      logSelection: seq ?? state.logSelection,
    })),
  logSelection: null,
  selectLogLine: (logSelection) => set({ logSelection }),
  modelId: null,
  showModel: (modelId) => set({ section: "library", modelId }),
}));
