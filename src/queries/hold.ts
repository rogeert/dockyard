import { useMemo } from "react";
import { buildHold, type Hold, holdItems, hullColours } from "@/domain/hold";
import { useServer } from "@/state/server";
import { useSystem } from "@/state/system";
import { useModelScan } from "./models";

/** The models in memory now, against the memory there is. */
export function useHold(): Hold {
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const sample = useSystem((s) => s.history.at(-1) ?? null);
  const models = useModelScan().data?.models;
  return useMemo(
    () => buildHold(holdItems(status, routerModels, models ?? []), sample),
    [status, routerModels, models, sample],
  );
}

/** The container colour of each installed model. */
export function useHullColours(): Map<string, number> {
  const models = useModelScan().data?.models;
  return useMemo(() => hullColours((models ?? []).map((m) => m.id)), [models]);
}
