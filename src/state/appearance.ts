import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { type Accent, isAccent, isMode, type Mode } from "@/domain/appearance";
import { isRecord } from "@/domain/parse";

type AppearanceState = {
  mode: Mode;
  accent: Accent;
  setMode: (mode: Mode) => void;
  setAccent: (accent: Accent) => void;
};

const DEFAULTS = { mode: "system", accent: "indigo" } as const;

/**
 * Mode and accent are a preference of this window, not data Rust owns, so
 * they live in local storage rather than in the settings file.
 */
export const useAppearance = create<AppearanceState>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      setMode: (mode) => set({ mode }),
      setAccent: (accent) => set({ accent }),
    }),
    {
      name: "dockyard.appearance",
      // Version 3 is the Native workspace design, with Indigo by default.
      version: 3,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ mode, accent }) => ({ mode, accent }),
      // Earlier versions had other accents: start from the new default,
      // keeping the mode.
      migrate: (stored) =>
        isRecord(stored) && isMode(stored.mode) ? { mode: stored.mode } : {},
      // Stored data is outside input: keep only values we recognise.
      merge: (stored, current) => {
        if (!isRecord(stored)) return current;
        return {
          ...current,
          mode: isMode(stored.mode) ? stored.mode : current.mode,
          accent: isAccent(stored.accent) ? stored.accent : current.accent,
        };
      },
    },
  ),
);
