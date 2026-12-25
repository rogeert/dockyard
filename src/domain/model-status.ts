import { formatBytes } from "./bytes";
import { formatLastUsed, type LocalModel } from "./models";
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
export function modelNote(
  model: LocalModel,
  state: ModelStatus,
  nowMs: number,
): string {
  switch (state.kind) {
    case "loaded":
      return state.gpuMemory === null
        ? "Loaded"
        : `${formatBytes(state.gpuMemory)} on the GPU`;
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
      return model.lastUsed === null
        ? "Never used"
        : `used ${formatLastUsed(model.lastUsed, nowMs).toLowerCase()}`;
  }
}

/** Whether the note is about a problem with the files. */
export function isProblem(state: ModelStatus): boolean {
  return state.kind === "incomplete" || state.kind === "unreadable";
}
