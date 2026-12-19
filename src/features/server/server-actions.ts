import { useServerControl } from "@/components/server-controls";
import type { Settings } from "@/domain/settings";
import {
  useStartRouter,
  useStartServer,
  useStopServer,
} from "@/queries/server";
import { usePatchSettings, useSettings } from "@/queries/settings";

/** Saves a change to the settings, queued after any other change. */
export function useSaveSettings() {
  const update = usePatchSettings();
  return {
    save: (change: (current: Settings) => Settings): Promise<Settings> =>
      update.mutateAsync(change),
    pending: update.isPending,
    error: update.error?.message ?? null,
  };
}

/** Starts the server the way the saved settings say, or says it cannot. */
export function useStartNow() {
  const settings = useSettings();
  const control = useServerControl();
  const start = useStartServer();
  const startRouter = useStartRouter();
  const stop = useStopServer();
  const error = start.error ?? startRouter.error ?? stop.error;
  return {
    /** Starts (or restarts) in the given mode. Returns false if no model is picked. */
    startIn: (mode: "single" | "router"): boolean => {
      if (mode === "router") {
        startRouter.mutate();
        return true;
      }
      if (!control.target) return false;
      start.mutate(control.target.id);
      return true;
    },
    mode: settings.data?.server.mode ?? "single",
    error: error?.message ?? null,
  };
}
