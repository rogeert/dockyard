import { create } from "zustand";
import { pushSample, type SystemSample } from "@/domain/system";

/** Seconds of history kept for the small charts. */
const HISTORY = 60;

type SystemState = {
  history: SystemSample[];
  error: string | null;
  add: (sample: SystemSample) => void;
  setError: (error: string) => void;
};

/** Live usage samples, newest last. */
export const useSystem = create<SystemState>()((set) => ({
  history: [],
  error: null,
  add: (sample) =>
    set((state) => ({
      history: pushSample(state.history, sample, HISTORY),
      error: null,
    })),
  setError: (error) => set({ error }),
}));
