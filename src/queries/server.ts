import { useIsMutating, useMutation } from "@tanstack/react-query";
import { useEffect } from "react";
import type { AppError } from "@/domain/app-error";
import { toAppError } from "@/domain/app-error";
import type { ServerStatus } from "@/domain/server";
import {
  connectServer,
  installLlamaServer,
  loadModel,
  onServerInstalled,
  startRouter,
  startServer,
  stopServer,
  unloadModel,
} from "@/lib/tauri/server";
import { hasNativeWindow } from "@/lib/tauri/window";
import { useServer, useServerPrefs } from "@/state/server";

/** Connects the window to the server's live status and output, once. */
export function useServerConnection(): void {
  useEffect(() => {
    if (!hasNativeWindow) return;
    const { receive, connect, setEventError } = useServer.getState();
    connectServer(receive, setEventError)
      .then(connect)
      .catch((error: unknown) => setEventError(toAppError(error).message));
    return onServerInstalled(useServer.getState().installed);
  }, []);
}

/**
 * Downloads llama-server when it is missing. Progress lives in the server
 * store, since it is a live stream rather than a query result.
 */
export function useInstallServer() {
  const setInstall = useServer((s) => s.setInstall);
  const installed = useServer((s) => s.installed);
  return useMutation<void, AppError, void>({
    mutationKey: ["install-llama-server"],
    mutationFn: () => installLlamaServer(setInstall),
    onMutate: () => setInstall({ state: "downloading", received: 0, total: 0 }),
    onSuccess: installed,
    onError: (error) => setInstall({ state: "failed", message: error.message }),
  });
}

const SERVER_MUTATION = ["server"];

/**
 * Whether any Start or Stop is in flight anywhere in the window, so every
 * control waits rather than only the one that was pressed.
 */
export function useServerCommandPending(): boolean {
  return useIsMutating({ mutationKey: SERVER_MUTATION }) > 0;
}

// Status comes only from the event channel: a command's reply can arrive
// after a newer event (a fast stop reports Stopped before the reply), so
// replies never overwrite it.
export function useStartServer() {
  const setLastModelId = useServerPrefs((s) => s.setLastModelId);
  return useMutation<ServerStatus, AppError, string>({
    mutationKey: SERVER_MUTATION.concat("start"),
    mutationFn: startServer,
    onMutate: (modelId) => setLastModelId(modelId),
  });
}

export function useStartRouter() {
  return useMutation<ServerStatus, AppError, void>({
    mutationKey: SERVER_MUTATION.concat("router"),
    mutationFn: () => startRouter(),
  });
}

export type ModelAction = { id: string; action: "load" | "unload" };

/** Loads or unloads one model in router mode. */
export function useModelAction() {
  return useMutation<void, AppError, ModelAction>({
    mutationKey: ["router-model"],
    mutationFn: ({ id, action }) =>
      action === "load" ? loadModel(id) : unloadModel(id),
  });
}

export function useStopServer() {
  return useMutation<ServerStatus, AppError, void>({
    mutationKey: SERVER_MUTATION.concat("stop"),
    mutationFn: () => stopServer(),
  });
}
