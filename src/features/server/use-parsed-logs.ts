import { useMemo, useRef } from "react";
import {
  emptyParseState,
  type LogParseState,
  type ParsedLog,
  parseLogLines,
} from "@/domain/logs";
import { useServer } from "@/state/server";

/**
 * The server's output read into levels, sources and fields. Lines already
 * parsed are reused by sequence number, so a new batch costs only its lines.
 */
export function useParsedLogs(): ParsedLog[] {
  const logs = useServer((s) => s.logs);
  const state = useRef<LogParseState>(emptyParseState());
  return useMemo(() => {
    // Parsing is deterministic, so redoing it in Strict Mode is harmless.
    state.current = parseLogLines(logs, state.current);
    return state.current.lines;
  }, [logs]);
}
