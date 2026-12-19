import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { isRecord } from "@/domain/parse";
import { installProgress, type UpdateStatus } from "@/domain/updates";
import { stopServer } from "@/lib/tauri/server";
import {
  canUpdate,
  checkForUpdate,
  restartApp,
  type Update,
} from "@/lib/tauri/updater";

interface UpdatesState {
  status: UpdateStatus;
  /** Ask GitHub for a newer version each time Dockyard starts. */
  checkOnStart: boolean;
  setCheckOnStart(on: boolean): void;
  /** A quiet check keeps problems to itself, such as having no internet. */
  check(options?: { quiet: boolean }): Promise<void>;
  install(): Promise<void>;
}

let found: Update | null = null;

export const useUpdates = create<UpdatesState>()(
  persist(
    (set, get) => ({
      status: { kind: "unknown" },
      checkOnStart: true,
      setCheckOnStart: (checkOnStart) => set({ checkOnStart }),

      async check({ quiet } = { quiet: false }) {
        const { kind } = get().status;
        if (!canUpdate || kind === "checking" || kind === "installing") return;
        set({ status: { kind: "checking" } });
        try {
          found = await checkForUpdate();
          set({
            status: found
              ? {
                  kind: "available",
                  version: found.version,
                  notes: found.body ?? "",
                }
              : { kind: "current" },
          });
        } catch (error) {
          console.error("Checking for updates failed", error);
          const message =
            "GitHub could not be reached, or it has no release yet. Check your connection and try again.";
          set({
            status: quiet ? { kind: "unknown" } : { kind: "failed", message },
          });
        }
      },

      async install() {
        if (!found) return;
        const update = found;
        const { version } = update;
        set({ status: { kind: "installing", version, progress: null } });
        try {
          // On Windows the installer ends the app without asking it to
          // close: stop the server first, so the model is unloaded cleanly.
          await stopServer();
          let total = 0;
          let received = 0;
          await update.downloadAndInstall((event) => {
            if (event.event === "Started")
              total = event.data.contentLength ?? 0;
            if (event.event !== "Progress") return;
            received += event.data.chunkLength;
            set({
              status: {
                kind: "installing",
                version,
                progress: installProgress(received, total),
              },
            });
          });
          await restartApp();
        } catch (error) {
          console.error("Installing the update failed", error);
          const message = `Version ${version} could not be installed. Try again, or download it from GitHub.`;
          set({ status: { kind: "failed", message } });
        }
      },
    }),
    {
      name: "dockyard.updates",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ checkOnStart }) => ({ checkOnStart }),
      // Stored data is outside input: keep only values we recognise.
      merge: (stored, current) =>
        isRecord(stored) && typeof stored.checkOnStart === "boolean"
          ? { ...current, checkOnStart: stored.checkOnStart }
          : current,
    },
  ),
);
