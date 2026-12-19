import {
  type LogLine,
  type RequestTiming,
  requestTimings,
} from "@/domain/server";
import { useServer } from "@/state/server";

// Reading the log is the costly part, and two parts of the page need it, so
// the result is kept for as long as the log array is the same one.
let lastLogs: readonly LogLine[] | null = null;
let lastRequests: RequestTiming[] = [];

/** The requests answered in this run, newest first. */
export function useRequests(): RequestTiming[] {
  const logs = useServer((s) => s.logs);
  if (logs !== lastLogs) {
    lastRequests = requestTimings(logs);
    lastLogs = logs;
  }
  return lastRequests;
}
