import { useMemo } from "react";
import { type RequestTiming, requestTimings } from "@/domain/server";
import { useServer } from "./server";

/**
 * The requests of this run, read from the server log. Parsing is the costly
 * part, so it is redone only when lines arrive. `servedName` is the model a
 * single-model server answers with, for requests the log does not name.
 */
export function useRequestTimings(): {
  requests: RequestTiming[];
  servedName: string | null;
} {
  const logs = useServer((s) => s.logs);
  const status = useServer((s) => s.status);
  const requests = useMemo(() => requestTimings(logs), [logs]);
  const servedName =
    status.state !== "stopped" && status.model.mode === "single"
      ? status.model.name
      : null;
  return { requests, servedName };
}
