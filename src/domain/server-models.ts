import { apiName, type LocalModel, modelQuant, modelTitle } from "./models";
import type { LoadState, RouterModel, ServerStatus } from "./server";
import type { ServeMode } from "./settings";

/** What a model is doing on the server, for its row. */
export type RowStatus =
  | { kind: "offline" }
  | { kind: "serving" }
  | { kind: "available" }
  | { kind: "router"; state: LoadState };

export type ModelRow = {
  id: string;
  title: string;
  /** The name apps send in the request's model field. */
  alias: string;
  quant: string | null;
  status: RowStatus;
  /** GPU memory in bytes while loaded in router mode, once known. */
  gpuMemory: number | null;
};

/** One row per complete installed model, in the order given. */
export function buildModelRows(input: {
  models: readonly LocalModel[];
  routerModels: readonly RouterModel[];
  status: ServerStatus;
  mode: ServeMode;
}): ModelRow[] {
  const complete = input.models.filter((model) => model.complete);
  const { status: live } = input;
  return complete.map((model) => {
    const entry = input.routerModels.find((m) => m.id === model.id);
    let status: RowStatus = { kind: "offline" };
    if (live.state === "running") {
      if (live.model.mode === "router") {
        // A server serving every model, whatever the setting says now.
        status = { kind: "router", state: entry?.state ?? "unloaded" };
      } else {
        status =
          live.model.id === model.id
            ? { kind: "serving" }
            : { kind: "available" };
      }
    }
    return {
      id: model.id,
      title: modelTitle(model),
      alias: entry?.alias ?? apiName(model, complete),
      quant: modelQuant(model),
      status,
      gpuMemory: entry?.state === "loaded" ? entry.gpuMemory : null,
    };
  });
}

/** Rows loaded now, for the "N of M loaded" note. */
export function loadedCount(rows: readonly ModelRow[]): number {
  return rows.filter(
    (row) =>
      row.status.kind === "router" &&
      (row.status.state === "loaded" ||
        row.status.state === "loading" ||
        row.status.state === "sleeping"),
  ).length;
}
