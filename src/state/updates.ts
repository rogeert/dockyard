import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { isRecord } from "@/domain/parse";
import {
  pendingUpdate,
  type UpdateState,
  updateErrorMessage,
} from "@/domain/updates";
import {
  checkForUpdate,
  type FoundUpdate,
  installUpdate,
  restartApp,
} from "@/lib/tauri/updater";

type UpdatesStore = {
  /** Check by itself once a day; the person can turn it off. */
  autoCheck: boolean;
  lastCheckedAt: number | null;
  status: UpdateState;
  setAutoCheck: (on: boolean) => void;
  check: () => Promise<void>;
  install: () => Promise<void>;
};

// The plugin's handle to a found update; not data, so kept out of the store.
let found: FoundUpdate | null = null;

export const useUpdates = create<UpdatesStore>()(
  persist(
    (set, get) => ({
      autoCheck: true,
      lastCheckedAt: null,
      status: { state: "idle" },
      setAutoCheck: (autoCheck) => set({ autoCheck }),
      check: async () => {
        const busy = get().status.state;
        if (busy === "checking" || busy === "downloading") return;
        if (busy === "installing") return;
        set({ status: { state: "checking" } });
        try {
          found = await checkForUpdate();
          const now = Date.now();
          set({
            lastCheckedAt: now,
            status: found
              ? { state: "available", update: found.info }
              : { state: "current", checkedAt: now },
          });
        } catch (error) {
          found = null;
          set({
            status: {
              state: "failed",
              message: updateErrorMessage(error),
              update: null,
            },
          });
        }
      },
      install: async () => {
        const update = pendingUpdate(get().status);
        if (!found || !update) return;
        const target = found;
        set({
          status: { state: "downloading", update, received: 0, total: null },
        });
        try {
          await installUpdate(target, (received, total) =>
            set({ status: { state: "downloading", update, received, total } }),
          );
          set({ status: { state: "installing", update } });
          await restartApp();
        } catch (error) {
          set({
            status: {
              state: "failed",
              message: updateErrorMessage(error),
              update,
            },
          });
        }
      },
    }),
    {
      name: "dockyard.updates",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ autoCheck, lastCheckedAt }) => ({
        autoCheck,
        lastCheckedAt,
      }),
      // Stored data is outside input: keep only values we recognise.
      merge: (stored, current) => {
        if (!isRecord(stored)) return current;
        return {
          ...current,
          autoCheck:
            typeof stored.autoCheck === "boolean"
              ? stored.autoCheck
              : current.autoCheck,
          lastCheckedAt:
            typeof stored.lastCheckedAt === "number"
              ? stored.lastCheckedAt
              : null,
        };
      },
    },
  ),
);
