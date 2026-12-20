import { type ModelUpdates, parseModelUpdates } from "@/domain/model-updates";
import { isVoid } from "@/domain/models";
import { integer } from "@/domain/parse";
import { call } from "./invoke";

/** `force` checks Hugging Face now instead of using the saved result. */
export function modelUpdates(force: boolean): Promise<ModelUpdates> {
  return call("model_updates", parseModelUpdates, { force });
}

export function ignoreModelUpdate(modelId: string): Promise<void> {
  return call("ignore_model_update", isVoid, { modelId });
}

/** Queues the new files; resolves to the download's id. */
export function downloadModelUpdate(modelId: string): Promise<number> {
  return call("download_model_update", (v) => integer(v, "A download id"), {
    modelId,
  });
}
