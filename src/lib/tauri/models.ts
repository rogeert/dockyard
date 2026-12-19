import { listen } from "@tauri-apps/api/event";
import {
  type DeleteResult,
  isVoid,
  type ModelFile,
  parseDeleteResult,
  parseScanResult,
  type ScanResult,
} from "@/domain/models";
import { call } from "./invoke";
import { hasNativeWindow } from "./window";

export function scanModels(): Promise<ScanResult> {
  return call("scan_models", parseScanResult);
}

/**
 * Deletes every file of the model. Rust scans again and refuses if the files
 * differ from the ones the person confirmed.
 */
export function deleteModel(
  id: string,
  files: readonly ModelFile[],
): Promise<DeleteResult> {
  return call("delete_model", parseDeleteResult, { id, files });
}

export function deletePartial(path: string): Promise<DeleteResult> {
  return call("delete_partial", parseDeleteResult, { path });
}

export function revealModel(id: string): Promise<void> {
  return call("reveal_model", isVoid, { id });
}

export function openModelsFolder(): Promise<void> {
  return call("open_models_folder", isVoid);
}

/** Calls back when files in the models folder change. Returns a stop function. */
export function onModelsChanged(callback: () => void): () => void {
  if (!hasNativeWindow) return () => {};
  let stop: (() => void) | null = null;
  let stopped = false;
  listen("models-changed", () => callback()).then((unlisten) => {
    if (stopped) unlisten();
    else stop = unlisten;
  });
  return () => {
    stopped = true;
    stop?.();
  };
}
