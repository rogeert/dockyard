import { describe, expect, it } from "vitest";
import {
  buildHold,
  type HoldItem,
  HULLS,
  holdBoxes,
  holdItems,
  holdNote,
  hullColours,
  hullFor,
  scaleMarks,
} from "./hold";
import type { LocalModel } from "./models";
import type { SystemSample } from "./system";

const GB = 1e9;

const item = (id: string, gb: number | null): HoldItem => ({
  id,
  name: id,
  bytes: gb === null ? null : gb * GB,
  estimated: false,
  loading: false,
  asleep: false,
  canUnload: true,
});

const sample = (gpu: { used: number; total: number } | null): SystemSample => ({
  atMs: 0,
  cpuName: "CPU",
  cpu: 1,
  memoryUsed: 10 * GB,
  memoryTotal: 32 * GB,
  diskFree: null,
  diskTotal: null,
  gpu: gpu && {
    name: "GPU",
    load: 0,
    memoryUsed: gpu.used * GB,
    memoryTotal: gpu.total * GB,
    temperature: null,
  },
  serverMemory: null,
});

const model = (id: string, size: number): LocalModel => ({
  id,
  stem: id,
  folder: "",
  files: [{ path: `${id}.gguf`, size }],
  size,
  modified: 0,
  lastUsed: null,
  shardTotal: null,
  complete: true,
  gguf: null,
  headerError: null,
});

describe("hullColours", () => {
  it("uses every colour before repeating one", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    expect(new Set(hullColours(ids).values()).size).toBe(HULLS);
  });
  it("does not depend on the order", () => {
    expect(hullColours(["a", "b", "c"])).toEqual(hullColours(["c", "a", "b"]));
  });
  it("stays within the six colours", () => {
    const ids = Array.from({ length: 40 }, (_, i) => `model-${i}`);
    for (const colour of [...hullColours(ids).values(), hullFor("x/y")]) {
      expect(colour).toBeGreaterThanOrEqual(1);
      expect(colour).toBeLessThanOrEqual(HULLS);
    }
  });
});

describe("holdItems", () => {
  const router = {
    state: "running",
    model: { mode: "router", host: "127.0.0.1", port: 8080 },
    sinceMs: 0,
    readyMs: 0,
  } as const;

  it("uses the measured size, or an estimate from the file", () => {
    const items = holdItems(
      router,
      [
        { id: "a", alias: "a", state: "loaded", gpuMemory: 3 * GB },
        { id: "b", alias: "b", state: "loaded", gpuMemory: null },
        { id: "c", alias: "c", state: "unloaded", gpuMemory: null },
      ],
      [model("a", 2 * GB), model("b", 10 * GB)],
    );
    expect(items.map((i) => [i.id, i.bytes, i.estimated])).toEqual([
      ["a", 3 * GB, false],
      ["b", 11.5 * GB, true],
    ]);
  });
  it("gives a sleeping model no memory", () => {
    const [asleep] = holdItems(
      router,
      [{ id: "a", alias: "a", state: "sleeping", gpuMemory: null }],
      [model("a", 2 * GB)],
    );
    expect(asleep).toMatchObject({ bytes: null, asleep: true });
  });
  it("is empty while the server is stopped", () => {
    expect(holdItems({ state: "stopped" }, [], [])).toEqual([]);
  });
});

describe("buildHold", () => {
  it("shows what other programs use", () => {
    const hold = buildHold([item("a", 8)], sample({ used: 9, total: 12 }));
    expect(hold).toMatchObject({ kind: "gpu", free: 3 * GB, other: 1 * GB });
  });
  it("falls back to RAM without a GPU reading", () => {
    expect(buildHold([], sample(null))).toMatchObject({
      kind: "ram",
      free: 22 * GB,
    });
  });
  it("knows nothing before the first reading", () => {
    expect(buildHold([], null)).toMatchObject({ total: null, free: null });
  });
});

describe("holdBoxes", () => {
  it("draws boxes to scale and marks narrow ones", () => {
    const hold = buildHold(
      [item("a", 6), item("b", 1)],
      sample({ used: 7, total: 12 }),
    );
    const { boxes, other } = holdBoxes(hold);
    expect(boxes.map((b) => b.narrow)).toEqual([false, true]);
    expect(boxes[0]?.share).toBeCloseTo(0.5);
    expect(other).toBe(0);
  });
  it("leaves only the space the boxes do not cover", () => {
    // A 9 GB estimate where only 2 GB is in use.
    const hold = buildHold([item("a", 9)], sample({ used: 2, total: 12 }));
    expect(holdBoxes(hold).free).toBeCloseTo(0.25);
  });
  it("never goes past the bar", () => {
    const hold = buildHold(
      [item("a", 10), item("b", 10)],
      sample({ used: 12, total: 12 }),
    );
    const sum = holdBoxes(hold).boxes.reduce((n, b) => n + b.share, 0);
    expect(sum).toBeCloseTo(1);
  });
});

describe("scaleMarks", () => {
  it("keeps the marks few", () => {
    expect(scaleMarks(12.9 * GB).map((m) => m.gb)).toEqual([0, 4, 8, 12]);
    expect(scaleMarks(4 * GB).map((m) => m.gb)).toEqual([0, 1, 2, 3, 4]);
    expect(scaleMarks(96 * GB).length).toBeLessThanOrEqual(6);
  });
});

describe("holdNote", () => {
  it("says what happens at the limit", () => {
    const status = {
      state: "running",
      model: { mode: "router", host: "127.0.0.1", port: 8080 },
      sinceMs: 0,
      readyMs: 0,
    } as const;
    const at = { status, hasModels: true, maxLoaded: 2 };
    expect(holdNote({ ...at, loaded: 1 })).toContain("free space");
    expect(holdNote({ ...at, loaded: 2 })).toContain("least recently used");
  });
});
