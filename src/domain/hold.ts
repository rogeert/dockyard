import { memoryNeeded } from "./discover";
import type { LocalModel } from "./models";
import { modelTitle } from "./models";
import { activeModels, type RouterModel, type ServerStatus } from "./server";
import type { SystemSample } from "./system";

/** How many container colours there are (`--hull-1` to `--hull-6`). */
export const HULLS = 6;

function hash(text: string): number {
  let value = 7;
  for (const char of text) {
    value = (value * 31 + (char.codePointAt(0) ?? 0)) % 1_000_003;
  }
  return value;
}

/**
 * One colour (1 to 6) for each installed model, the same on every page. The
 * name decides; a colour is only repeated once all six are in use.
 */
export function hullColours(ids: readonly string[]): Map<string, number> {
  const uses = new Array<number>(HULLS).fill(0);
  const colours = new Map<string, number>();
  for (const id of [...new Set(ids)].sort()) {
    const least = Math.min(...uses);
    let index = hash(id) % HULLS;
    while ((uses[index] ?? 0) > least) index = (index + 1) % HULLS;
    uses[index] = (uses[index] ?? 0) + 1;
    colours.set(id, index + 1);
  }
  return colours;
}

/** The colour for a model that is not installed, such as one on Hugging Face. */
export function hullFor(name: string): number {
  return (hash(name) % HULLS) + 1;
}

export type HoldItem = {
  id: string;
  name: string;
  /** Memory in bytes, or null when it cannot even be estimated. */
  bytes: number | null;
  /** True when the size comes from the file, not from the GPU. */
  estimated: boolean;
  loading: boolean;
  /** Unloaded after sitting idle: listed, but it holds no memory. */
  asleep: boolean;
  /** Only a server for all models can unload one of them. */
  canUnload: boolean;
};

export type Hold = {
  /** The memory drawn: the GPU's, or RAM when no GPU reports its own. */
  kind: "gpu" | "ram";
  /** Null until the first usage reading. */
  total: number | null;
  used: number | null;
  free: number | null;
  /** Used by the desktop and other programs. */
  other: number;
  items: HoldItem[];
};

/** What is in memory now. */
export function holdItems(
  status: ServerStatus,
  routerModels: readonly RouterModel[],
  models: readonly LocalModel[],
): HoldItem[] {
  if (status.state !== "running" && status.state !== "starting") return [];
  const estimate = (id: string) => {
    const model = models.find((m) => m.id === id);
    return model ? memoryNeeded(model.size, false).total : null;
  };
  const nameOf = (id: string, fallback: string) => {
    const model = models.find((m) => m.id === id);
    return model ? modelTitle(model) : fallback;
  };
  if (status.model.mode === "single") {
    const { id, name } = status.model;
    return [
      {
        id,
        name: nameOf(id, name),
        bytes: estimate(id),
        estimated: true,
        loading: status.state === "starting",
        asleep: false,
        canUnload: false,
      },
    ];
  }
  return activeModels(routerModels).map((m) => ({
    id: m.id,
    name: nameOf(m.id, m.alias),
    bytes: m.state === "sleeping" ? null : (m.gpuMemory ?? estimate(m.id)),
    estimated: m.gpuMemory === null,
    loading: m.state === "loading",
    asleep: m.state === "sleeping",
    canUnload: true,
  }));
}

export function buildHold(
  items: HoldItem[],
  sample: SystemSample | null,
): Hold {
  const gpu = sample?.gpu ?? null;
  const kind = gpu || !sample ? "gpu" : "ram";
  const total = gpu?.memoryTotal ?? sample?.memoryTotal ?? null;
  const used = gpu?.memoryUsed ?? sample?.memoryUsed ?? null;
  if (total === null || used === null) {
    return { kind, total: null, used: null, free: null, other: 0, items };
  }
  const models = items.reduce((sum, item) => sum + (item.bytes ?? 0), 0);
  return {
    kind,
    total,
    used,
    free: Math.max(0, total - used),
    // Estimates can be larger than what is really in use.
    other: Math.max(0, used - models),
    items,
  };
}

/** An item too narrow to carry its name; it is listed under the bar instead. */
const NARROW = 0.18;

export type HoldBox = { item: HoldItem; share: number; narrow: boolean };

/**
 * Widths as fractions of the whole bar. A model that spills into RAM or an
 * estimate that is too high can add up to more than the memory there is; the
 * boxes then share the bar in proportion.
 */
export function holdBoxes(hold: Hold): {
  boxes: HoldBox[];
  other: number;
  /** What is left of the bar. */
  free: number;
  /** The bytes the whole bar stands for. */
  whole: number;
} {
  const known = hold.items.reduce((sum, item) => sum + (item.bytes ?? 0), 0);
  const whole = Math.max(hold.total ?? 0, known + hold.other);
  const share = (bytes: number) => (whole > 0 ? bytes / whole : 0);
  return {
    whole,
    free: whole > 0 ? Math.max(0, 1 - share(known + hold.other)) : 0,
    boxes: hold.items.map((item) => {
      const width = share(item.bytes ?? 0);
      return { item, share: width, narrow: width < NARROW };
    }),
    other: share(hold.other),
  };
}

/** Whole-GB marks under the bar, at most six of them. */
export function scaleMarks(total: number): { gb: number; at: number }[] {
  const gb = total / 1e9;
  const step = [1, 2, 4, 8, 16, 32, 64, 128].find((s) => gb / s <= 5) ?? 256;
  const marks: { gb: number; at: number }[] = [];
  for (let value = 0; value <= gb; value += step) {
    marks.push({ gb: value, at: value / gb });
  }
  return marks;
}

/** What the next request does with the memory, in one line. */
export function holdNote(input: {
  status: ServerStatus;
  hasModels: boolean;
  loaded: number;
  maxLoaded: number;
}): string {
  const { status, hasModels, loaded, maxLoaded } = input;
  if (!hasModels) return "No models yet, so there is nothing to load";
  if (status.state === "crashed") {
    return "Nothing is loaded because the server crashed";
  }
  if (status.state === "stopping") return "The server is stopping";
  if (status.state !== "running" && status.state !== "starting") {
    return "Nothing is loaded while the server is stopped";
  }
  if (status.model.mode === "single") {
    return "This model stays loaded until the server stops";
  }
  if (loaded === 0) return "The first request loads the model it names";
  return loaded < maxLoaded
    ? "The next model an app asks for loads into the free space"
    : `At the limit of ${maxLoaded}, the next model replaces the least recently used one`;
}
