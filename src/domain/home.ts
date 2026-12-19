import type { ServerStatus } from "./server";
import { STATUS_LABELS } from "./server";
import type { SystemSample } from "./system";

export function greeting(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export type SummaryTone = "success" | "danger" | "muted" | "accent" | "warning";
export type SummaryPart = { text: string; tone: SummaryTone };

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * The three tinted phrases of Home's sentence: the server's state, what is
 * loaded and what is downloading.
 */
export function summaryParts(input: {
  status: ServerStatus;
  loaded: number;
  downloading: number;
}): [SummaryPart, SummaryPart, SummaryPart] {
  const { status, loaded, downloading } = input;
  const state = status.state;
  return [
    {
      text: STATUS_LABELS[state].toLowerCase(),
      tone:
        state === "running"
          ? "success"
          : state === "crashed"
            ? "danger"
            : "muted",
    },
    {
      text:
        loaded > 0
          ? `${plural(loaded, "model", "models")} loaded`
          : "nothing loaded",
      tone: "accent",
    },
    {
      text:
        downloading > 0
          ? `${plural(downloading, "download", "downloads")} going`
          : "no downloads",
      tone: "warning",
    },
  ];
}

const GB = 1_000_000_000;

/** "Saturday, December 19 · CPU · GPU · 32 GB RAM", leaving out what is unknown. */
export function headerLine(date: Date, sample: SystemSample | null): string {
  const day = date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const parts = [day];
  if (sample?.cpuName) parts.push(sample.cpuName);
  if (sample?.gpu) {
    parts.push(
      `${sample.gpu.name} ${Math.round(sample.gpu.memoryTotal / (1024 * 1024 * 1024))} GB`,
    );
  }
  if (sample && sample.memoryTotal > 0) {
    parts.push(`${Math.round(sample.memoryTotal / GB)} GB RAM`);
  }
  return parts.join(" · ");
}

/** The slot count under "Loaded now". */
export function slotsLabel(
  mode: "single" | "router",
  running: boolean,
  loaded: number,
  maxLoaded: number,
): string {
  if (mode !== "router") return "single model";
  return running
    ? `${loaded} of ${maxLoaded} slots`
    : `up to ${maxLoaded} at once`;
}

/** Free slots to draw as dashed rows, never negative. */
export function freeSlots(running: boolean, loaded: number, maxLoaded: number) {
  return running ? Math.max(0, maxLoaded - loaded) : 0;
}
