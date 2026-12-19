import { formatBytes } from "./bytes";
import type { LocalModel } from "./models";
import type { RouterModel, ServerStatus } from "./server";

/** What a model is doing in the server right now, or what is wrong with it. */
export type ModelStatus =
  | { kind: "loaded"; gpuMemory: number | null }
  | { kind: "loading" }
  | { kind: "asleep" }
  | { kind: "idle" }
  | { kind: "incomplete" }
  | { kind: "unreadable" };

/**
 * The state of one model. In single mode the served model counts as loaded
 * once the server is ready; in router mode the server's own list decides.
 */
export function modelStatus(
  model: LocalModel,
  status: ServerStatus,
  routerModels: readonly RouterModel[],
): ModelStatus {
  if (!model.complete) return { kind: "incomplete" };
  if (model.headerError) return { kind: "unreadable" };

  if (status.state === "running" || status.state === "starting") {
    if (status.model.mode === "single") {
      if (status.model.id !== model.id) return { kind: "idle" };
      return status.state === "running"
        ? { kind: "loaded", gpuMemory: null }
        : { kind: "loading" };
    }
  }
  const entry = routerModels.find((m) => m.id === model.id);
  if (!entry) return { kind: "idle" };
  switch (entry.state) {
    case "loaded":
      return { kind: "loaded", gpuMemory: entry.gpuMemory };
    case "loading":
      return { kind: "loading" };
    case "sleeping":
      return { kind: "asleep" };
    case "unloaded":
    case "failed":
      return { kind: "idle" };
  }
}

/** Whether the server holds the model in memory, or is loading it. */
export function isHeld(state: ModelStatus): boolean {
  return (
    state.kind === "loaded" ||
    state.kind === "loading" ||
    state.kind === "asleep"
  );
}

/** The short line under a model's name in the list. */
export function modelNote(model: LocalModel, state: ModelStatus): string {
  switch (state.kind) {
    case "loaded":
      return state.gpuMemory === null
        ? "Loaded"
        : `Loaded · ${formatBytes(state.gpuMemory)} GPU memory`;
    case "loading":
      return "Loading…";
    case "asleep":
      return "Asleep";
    case "incomplete":
      return model.shardTotal
        ? `Missing parts, ${model.files.length} of ${model.shardTotal}`
        : "Missing parts";
    case "unreadable":
      return "Unreadable header";
    case "idle":
      return model.shardTotal ? `${model.shardTotal} parts` : model.folder;
  }
}

/** How the note is coloured: a problem warns, a held model is quiet success. */
export function noteTone(state: ModelStatus): "warning" | "success" | "muted" {
  if (state.kind === "incomplete" || state.kind === "unreadable") {
    return "warning";
  }
  return isHeld(state) ? "success" : "muted";
}
