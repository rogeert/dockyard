import { describe, expect, it } from "vitest";
import { ParseError } from "./parse";
import { parseSample, pushSample, readings, series } from "./system";

const raw = {
  atMs: 1,
  cpuName: "Ryzen",
  cpu: 25.5,
  memoryUsed: 8_000_000_000,
  memoryTotal: 32_000_000_000,
  diskFree: 400_000_000_000,
  diskTotal: 1_000_000_000_000,
  gpu: {
    name: "RTX",
    load: 50,
    memoryUsed: 6_000_000_000,
    memoryTotal: 12_000_000_000,
    temperature: 60,
  },
  serverMemory: 2_600_000_000,
};

describe("system samples", () => {
  it("parses and turns into tiles", () => {
    const sample = parseSample(raw);
    const tiles = readings(sample);
    expect(tiles.map((t) => [t.key, t.display, t.unit])).toEqual([
      ["cpu", "26", "%"],
      ["memory", "8.0", "of 32.0 GB"],
      ["gpu", "50", "%"],
      ["gpuMemory", "6.0", "of 12.0 GB"],
      ["disk", "400", "GB free"],
      ["temperature", "60", "°C"],
    ]);
    expect(tiles[1]?.note).toBe("llama-server uses 2.6 GB");
  });

  it("marks GPU tiles unavailable without a GPU reading", () => {
    const tiles = readings(parseSample({ ...raw, gpu: null }));
    expect(tiles.find((t) => t.key === "gpu")?.value).toBeNull();
    expect(tiles.find((t) => t.key === "temperature")?.display).toBe("—");
  });

  it("keeps a bounded history as fractions", () => {
    let history = [parseSample(raw)];
    for (let i = 0; i < 5; i++)
      history = pushSample(history, parseSample({ ...raw, cpu: 100 }), 3);
    expect(history).toHaveLength(3);
    expect(series(history, "cpu")).toEqual([1, 1, 1]);
  });

  it("rejects bad data", () => {
    expect(() => parseSample({ ...raw, cpu: "high" })).toThrow(ParseError);
  });
});
