import { Channel } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { toAppError } from "@/domain/app-error";
import { isVoid } from "@/domain/models";
import { ParseError } from "@/domain/parse";
import {
  type InstallEvent,
  parseInstallEvent,
  parseServerConnection,
  parseServerEvent,
  parseServerStatus,
  type ServerConnection,
  type ServerEvent,
  type ServerStatus,
} from "@/domain/server";
import { call } from "./invoke";
import { hasNativeWindow } from "./window";

/**
 * Subscribes to server status and output. Events that fail to parse are
 * reported through `onError` rather than dropped silently.
 */
export function connectServer(
  onEvent: (event: ServerEvent) => void,
  onError: (message: string) => void,
): Promise<ServerConnection> {
  const channel = new Channel<unknown>();
  channel.onmessage = (raw) => {
    try {
      onEvent(parseServerEvent(raw));
    } catch (error) {
      onError(toAppError(error).message);
    }
  };
  return call("server_connect", parseServerConnection, { onEvent: channel });
}

export function startServer(modelId: string): Promise<ServerStatus> {
  return call("start_server", parseServerStatus, { modelId });
}

/** Serves every installed model; apps pick one by name. */
export function startRouter(): Promise<ServerStatus> {
  return call("start_router", parseServerStatus);
}

export function loadModel(id: string): Promise<void> {
  return call("load_model", isVoid, { id });
}

export function unloadModel(id: string): Promise<void> {
  return call("unload_model", isVoid, { id });
}

/** Asks where to save the server output, and saves it. Null if cancelled. */
export function exportServerLog(): Promise<string | null> {
  return call("export_server_log", (value) =>
    value === null ? null : parseString(value),
  );
}

function parseString(value: unknown): string {
  if (typeof value !== "string") throw new ParseError("Expected a path.");
  return value;
}

export function stopServer(): Promise<ServerStatus> {
  return call("stop_server", parseServerStatus);
}

/** Downloads the pinned llama-server build when Dockyard has none. */
export function installLlamaServer(
  onEvent: (event: InstallEvent) => void,
): Promise<void> {
  const channel = new Channel<unknown>();
  channel.onmessage = (raw) => {
    // A malformed progress event only costs a progress update.
    try {
      onEvent(parseInstallEvent(raw));
    } catch {}
  };
  return call("install_llama_server", isVoid, { onEvent: channel });
}

/** Calls back once llama-server has been downloaded, from any window. */
export function onServerInstalled(callback: () => void): () => void {
  if (!hasNativeWindow) return () => {};
  let stop: (() => void) | null = null;
  let stopped = false;
  listen("llama-server-installed", () => callback()).then((unlisten) => {
    if (stopped) unlisten();
    else stop = unlisten;
  });
  return () => {
    stopped = true;
    stop?.();
  };
}
