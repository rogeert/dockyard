import { baseName } from "./download-view";
import type { DownloadInfo } from "./downloads";
import type { ModelStatus } from "./model-status";
import {
  apiName,
  cleanAlias,
  type LocalModel,
  modelQuant,
  modelTitle,
  type PartialFile,
} from "./models";
import {
  isRouter,
  type RequestTiming,
  type RouterModel,
  type ServerStatus,
  servedModelId,
  startBlocker,
} from "./server";
import type { ServeMode } from "./settings";
import type { SystemSample } from "./system";

/** The big name and the small line under it on a model's cover. */
export function coverText(model: LocalModel): { main: string; sub: string } {
  const title = modelTitle(model);
  const size = model.gguf?.sizeLabel?.trim() || null;
  // "Qwen3 8B" or "Qwen3-8B-Instruct": split at the parameter count.
  const match = /^(.*?)[\s_-]+(\d+(?:\.\d+)?[BM])(?:[\s_-]+(.*))?$/i.exec(
    title,
  );
  if (match?.[1]) {
    const rest = match[3] ? ` ${match[3].replace(/[_-]+/g, " ")}` : "";
    return { main: match[1], sub: `${size ?? match[2]}${rest}` };
  }
  return { main: title, sub: size ?? modelQuant(model) ?? "" };
}

/** One of four cover patterns, stable for a model so it never shuffles. */
export function coverVariant(id: string): 0 | 1 | 2 | 3 {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const variant = hash % 4;
  return variant === 0 ? 0 : variant === 1 ? 1 : variant === 2 ? 2 : 3;
}

export type PlayCommand =
  "start-single" | "start-router" | "stop-server" | "load" | "unload";

/** What the round button on a model does right now, and why when it cannot. */
export type PlayPlan =
  | { kind: "play"; label: string; command: PlayCommand }
  | { kind: "stop"; label: string; command: PlayCommand }
  | { kind: "busy"; label: string }
  | { kind: "blocked"; label: string; reason: string };

export function playPlan(input: {
  model: LocalModel;
  state: ModelStatus;
  status: ServerStatus;
  routerModels: readonly RouterModel[];
  /** The mode chosen in settings; it decides only while the server is down. */
  mode: ServeMode;
  binaryAvailable: boolean;
  installed: number;
  /** A load or unload for this model is in flight. */
  modelPending: boolean;
}): PlayPlan {
  const { model, state, status, routerModels, mode } = input;
  const title = modelTitle(model);
  if (state.kind === "incomplete") {
    return {
      kind: "blocked",
      label: `Play ${title}`,
      reason: "This model is missing parts.",
    };
  }
  if (state.kind === "unreadable") {
    return {
      kind: "blocked",
      label: `Play ${title}`,
      reason: "Dockyard cannot read this file's header.",
    };
  }
  if (input.modelPending) return { kind: "busy", label: `${title}, working` };

  const up = status.state === "running" || status.state === "starting";
  if (up && isRouter(status)) {
    if (status.state === "starting") {
      return { kind: "busy", label: "Server is starting" };
    }
    const entry = routerModels.find((m) => m.id === model.id);
    if (!entry) {
      return {
        kind: "blocked",
        label: `Load ${title}`,
        reason: "The server does not list this model yet.",
      };
    }
    if (entry.state === "loading") {
      return { kind: "busy", label: `Loading ${title}` };
    }
    if (entry.state === "loaded" || entry.state === "sleeping") {
      return { kind: "stop", label: `Unload ${title}`, command: "unload" };
    }
    return { kind: "play", label: `Load ${title}`, command: "load" };
  }
  if (up) {
    // One model runs: this one stops it, another one replaces it.
    if (status.state === "starting") {
      return servedModelId(status) === model.id
        ? { kind: "busy", label: `Starting ${title}` }
        : { kind: "busy", label: "Server is starting" };
    }
    if (servedModelId(status) === model.id) {
      return { kind: "stop", label: `Stop ${title}`, command: "stop-server" };
    }
    // Say so: apps using the served model lose it.
    const served = status.model.mode === "single" ? status.model.name : "";
    return startPlan(
      input,
      "single",
      title,
      served ? `Replace ${served} with ${title}` : undefined,
    );
  }
  if (status.state === "stopping") {
    return { kind: "busy", label: "Server is stopping" };
  }
  return startPlan(input, mode, title);
}

function startPlan(
  input: Parameters<typeof playPlan>[0],
  mode: ServeMode,
  title: string,
  label?: string,
): PlayPlan {
  const blocker = startBlocker({
    binaryAvailable: input.binaryAvailable,
    status: input.status,
    mode,
    model: input.model,
    installed: input.installed,
  });
  if (blocker) {
    return {
      kind: "blocked",
      label: `Serve ${title}`,
      reason: blocker,
    };
  }
  return mode === "router"
    ? {
        kind: "play",
        label: "Start the server for all models",
        command: "start-router",
      }
    : {
        kind: "play",
        label: label ?? `Serve ${title}`,
        command: "start-single",
      };
}

export type Fit = {
  verdict: "fits" | "tight" | "too-big" | "unknown";
  /** Share of GPU memory, 0 to 100. */
  modelPercent: number;
  otherPercent: number;
  /** "6.9 of 12 GB" needs the numbers: the caller formats them. */
  modelBytes: number;
  totalBytes: number | null;
};

/**
 * How a model sits in GPU memory. A loaded model is already part of the
 * used memory, so it is taken out of what others use.
 */
export function fitOnGpu(input: {
  modelBytes: number;
  loaded: boolean;
  gpuTotal: number | null;
  gpuUsed: number | null;
}): Fit {
  const { modelBytes, gpuTotal } = input;
  if (gpuTotal === null || gpuTotal <= 0) {
    return {
      verdict: "unknown",
      modelPercent: 0,
      otherPercent: 0,
      modelBytes,
      totalBytes: null,
    };
  }
  const used = input.gpuUsed ?? 0;
  const other = Math.max(0, input.loaded ? used - modelBytes : used);
  const free = Math.max(0, gpuTotal - other);
  const percent = (bytes: number) =>
    Math.max(0, Math.min(100, (bytes / gpuTotal) * 100));
  const verdict =
    modelBytes <= free * 0.9
      ? "fits"
      : modelBytes <= free
        ? "tight"
        : "too-big";
  return {
    verdict,
    modelPercent: percent(modelBytes),
    otherPercent: Math.min(percent(other), 100 - percent(modelBytes)),
    modelBytes,
    totalBytes: gpuTotal,
  };
}

export const FIT_TEXT: Record<Fit["verdict"], string> = {
  fits: "Fits on the graphics card",
  tight: "Tight fit, part may spill to RAM",
  "too-big": "Not enough free GPU memory, part runs on the CPU",
  unknown: "GPU memory is not reported on this computer",
};

export type ModelRequests = {
  count: number;
  /** Mean tokens per second over those requests, or null with none. */
  averageSpeed: number | null;
  lastAtMs: number | null;
};

/**
 * Requests that one model answered. In single mode the log has no model
 * name, so those requests belong to the one model served.
 */
export function requestsFor(
  requests: readonly RequestTiming[],
  alias: string,
  servedSingle: boolean,
): ModelRequests {
  const mine = requests.filter((r) =>
    r.model === null ? servedSingle : r.model === alias,
  );
  if (mine.length === 0) {
    return { count: 0, averageSpeed: null, lastAtMs: null };
  }
  const speed = mine.reduce((sum, r) => sum + r.tokensPerSecond, 0);
  return {
    count: mine.length,
    averageSpeed: speed / mine.length,
    lastAtMs: Math.max(...mine.map((r) => r.atMs)),
  };
}

/** Whether a download in the list already stands for this partial file. */
export function partialIsListed(
  partial: PartialFile,
  downloads: readonly DownloadInfo[],
): boolean {
  const name = baseName(partial.path).replace(/\.part$/i, "");
  return downloads.some(
    (d) => d.state.state !== "done" && baseName(d.file) === name,
  );
}

/** The file name a partial download will have once it is complete. */
export function partialName(partial: PartialFile): string {
  return baseName(partial.path).replace(/\.part$/i, "");
}

/** "Core i7, RTX 4070 Ti 12 GB, 32 GB RAM", leaving out what is unknown. */
export function hardwareLine(sample: SystemSample | null): string {
  if (!sample) return "";
  const GiB = 1024 ** 3;
  const parts: string[] = [];
  if (sample.cpuName) parts.push(sample.cpuName);
  if (sample.gpu) {
    parts.push(
      `${sample.gpu.name} ${Math.round(sample.gpu.memoryTotal / GiB)} GB`,
    );
  }
  if (sample.memoryTotal > 0) {
    parts.push(`${Math.round(sample.memoryTotal / GiB)} GB RAM`);
  }
  return parts.join(", ");
}

/** The model to show in the inspector: the picked one, else loaded, else first. */
export function pickSelected<T extends { id: string }>(
  visible: readonly T[],
  selectedId: string | null,
  isLoaded: (item: T) => boolean,
): T | null {
  return (
    visible.find((item) => item.id === selectedId) ??
    visible.find(isLoaded) ??
    visible[0] ??
    null
  );
}

/** The sentence under the title, in the words of the mode in use. */
export function libraryHint(mode: ServeMode): string {
  return mode === "router"
    ? "Press play to load a model. Apps can also ask for any model by name."
    : "Press play to serve a model. One model runs at a time.";
}

/**
 * The name apps use for every model in one pass. Calling `apiName` per model
 * would compare each against all the others, which is slow for hundreds.
 */
export function apiNames(models: readonly LocalModel[]): Map<string, string> {
  const groups = new Map<string, LocalModel[]>();
  for (const model of models) {
    if (!model.complete) continue;
    const key = cleanAlias(model.stem);
    const group = groups.get(key);
    if (group) group.push(model);
    else groups.set(key, [model]);
  }
  const names = new Map<string, string>();
  for (const group of groups.values()) {
    for (const model of group) names.set(model.id, apiName(model, group));
  }
  // Incomplete models never get served, but still show their file name.
  for (const model of models) {
    if (!names.has(model.id)) names.set(model.id, cleanAlias(model.stem));
  }
  return names;
}
