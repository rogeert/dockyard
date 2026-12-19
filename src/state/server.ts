import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import {
  appendLogs,
  type InstallState,
  type LogLine,
  type RouterModel,
  type ServerConnection,
  type ServerEvent,
  type ServerStatus,
} from "@/domain/server";

/** Lines kept in the webview; Rust keeps the same number. */
const LOG_CAPACITY = 10_000;

type ServerState = {
  /** False until the first connection to Rust succeeds. */
  connected: boolean;
  binaryAvailable: boolean;
  /** Downloading llama-server when it is missing. */
  install: InstallState;
  status: ServerStatus;
  logs: LogLine[];
  /** Router mode: every model and whether it is loaded. */
  models: RouterModel[];
  eventError: string | null;
  /** Set once a status event arrives; the snapshot must not overwrite it. */
  statusFromEvent: boolean;
  modelsFromEvent: boolean;
  receive: (event: ServerEvent) => void;
  connect: (connection: ServerConnection) => void;
  setEventError: (message: string) => void;
  setInstall: (install: InstallState) => void;
  /** llama-server is now on disk, downloaded from this or another window. */
  installed: () => void;
};

/** Live server status and output, fed by the Rust channel. */
export const useServer = create<ServerState>()((set) => ({
  connected: false,
  binaryAvailable: true,
  install: { state: "idle" },
  status: { state: "stopped" },
  logs: [],
  models: [],
  eventError: null,
  statusFromEvent: false,
  modelsFromEvent: false,
  receive: (event) =>
    set((state) => {
      switch (event.kind) {
        case "status":
          return { status: event.status, statusFromEvent: true };
        case "logs":
          return { logs: appendLogs(state.logs, event.lines, LOG_CAPACITY) };
        case "models":
          return { models: event.models, modelsFromEvent: true };
      }
    }),
  connect: ({ status, logs, models, binaryAvailable }) =>
    set((state) => ({
      connected: true,
      status: state.statusFromEvent ? state.status : status,
      models: state.modelsFromEvent ? state.models : models,
      binaryAvailable,
      logs: appendLogs(state.logs, logs, LOG_CAPACITY),
    })),
  setEventError: (eventError) => set({ eventError }),
  setInstall: (install) => set({ install }),
  installed: () => set({ binaryAvailable: true, install: { state: "idle" } }),
}));

type ServerPrefs = {
  /** The model Start uses when none is picked on screen. */
  lastModelId: string | null;
  setLastModelId: (id: string) => void;
};

export const useServerPrefs = create<ServerPrefs>()(
  persist(
    (set) => ({
      lastModelId: null,
      setLastModelId: (lastModelId) => set({ lastModelId }),
    }),
    {
      name: "dockyard.server",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ lastModelId }) => ({ lastModelId }),
      merge: (stored, current) => {
        const id =
          typeof stored === "object" &&
          stored !== null &&
          "lastModelId" in stored &&
          typeof stored.lastModelId === "string"
            ? stored.lastModelId
            : null;
        return { ...current, lastModelId: id };
      },
    },
  ),
);
