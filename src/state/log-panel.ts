import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { isRecord } from "@/domain/parse";

type LogPanelState = {
  /** The dark log panel beside the Server tabs. */
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
};

/** A preference of this window, kept across restarts like appearance. */
export const useLogPanel = create<LogPanelState>()(
  persist(
    (set) => ({
      open: true,
      setOpen: (open) => set({ open }),
      toggle: () => set((s) => ({ open: !s.open })),
    }),
    {
      name: "dockyard.log-panel",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ open }) => ({ open }),
      merge: (stored, current) =>
        isRecord(stored) && typeof stored.open === "boolean"
          ? { ...current, open: stored.open }
          : current,
    },
  ),
);
