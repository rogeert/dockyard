import { create } from "zustand";
import { MAX_COMPARE } from "@/domain/compare";

export type CompareEntry = { repo: string; name: string };

type CompareState = {
  entries: CompareEntry[];
  /** Whether the compare view replaces the detail panel. */
  open: boolean;
  toggle: (entry: CompareEntry) => void;
  clear: () => void;
  show: () => void;
  hide: () => void;
};

/** The models ticked for comparison; client state, so not in the query cache. */
export const useCompare = create<CompareState>()((set) => ({
  entries: [],
  open: false,
  toggle: (entry) =>
    set((state) => {
      const has = state.entries.some((e) => e.repo === entry.repo);
      const entries = has
        ? state.entries.filter((e) => e.repo !== entry.repo)
        : state.entries.length < MAX_COMPARE
          ? [...state.entries, entry]
          : state.entries;
      return { entries, open: entries.length >= 2 ? state.open : false };
    }),
  clear: () => set({ entries: [], open: false }),
  show: () => set((state) => ({ open: state.entries.length >= 2 })),
  hide: () => set({ open: false }),
}));
