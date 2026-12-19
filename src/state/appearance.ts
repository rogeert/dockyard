import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import {
  type Accent,
  isAccent,
  isMode,
  isPalette,
  type Mode,
  type Palette,
} from "@/domain/appearance";
import { isRecord } from "@/domain/parse";

type AppearanceState = {
  mode: Mode;
  accent: Accent;
  palette: Palette;
  setMode: (mode: Mode) => void;
  setAccent: (accent: Accent) => void;
  setPalette: (palette: Palette) => void;
};

const DEFAULTS = {
  mode: "system",
  accent: "ember",
  palette: "harbor",
} as const;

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
      setPalette: (palette) => set({ palette }),
    }),
    {
      name: "dockyard.appearance",
      // Version 2 brought the new design, with Ember as the default accent.
      version: 2,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ mode, accent, palette }) => ({ mode, accent, palette }),
      // Earlier versions defaulted to Cobalt and had Rose: start from the
      // new default, keeping the mode.
      migrate: (stored) =>
        isRecord(stored) && isMode(stored.mode) ? { mode: stored.mode } : {},
      // Stored data is outside input: keep only values we recognise.
      merge: (stored, current) => {
        if (!isRecord(stored)) return current;
        return {
          ...current,
          mode: isMode(stored.mode) ? stored.mode : current.mode,
          accent: isAccent(stored.accent) ? stored.accent : current.accent,
          palette: isPalette(stored.palette) ? stored.palette : current.palette,
        };
      },
    },
  ),
);
