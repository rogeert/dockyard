import { describe, expect, it } from "vitest";
import {
  buildSpecRows,
  type CompareModel,
  needPoints,
  popularityPoints,
  quantRows,
  scoreRows,
  sharedBenchmarks,
  shortName,
} from "./compare";
import { memoryNeeded } from "./discover";
import type { QuantOption, RepoInfo } from "./downloads";

const GB = 1e9;

function quant(label: string, size: number): QuantOption {
  return { key: label, label, size, complete: true, files: [] };
}

function model(
  name: string,
  over: Partial<RepoInfo["about"]>,
  quants: QuantOption[],
  fit: "gpu" | "none" = "gpu",
): CompareModel {
  const first = quants[0];
  return {
    repo: `a/${name}`,
    name,
    quants,
    info: {
      repo: `a/${name}`,
      gated: false,
      files: [],
      about: {
        downloads: 100,
        likes: 5,
        lastModified: "2026-12-01T00:00:00Z",
        licence: "mit",
        pipeline: null,
        parameters: 8e9,
        architecture: "llama",
        contextLength: 8192,
        hasProjector: false,
        ...over,
      },
    },
    choice: first
      ? { option: first, need: memoryNeeded(first.size, false), fit }
      : null,
  };
}

const ctx = { nowMs: Date.parse("2026-12-19T00:00:00Z"), beside: null };

describe("buildSpecRows", () => {
  const a = model("a", { downloads: 1000, contextLength: 32768 }, [
    quant("Q4_K_M", 4 * GB),
  ]);
  const b = model("b", { downloads: 10 }, [quant("Q4_K_M", 20 * GB)], "none");
  const rows = buildSpecRows([a, b], ctx);
  const row = (key: string) => rows.find((r) => r.key === key);

  it("marks the best value", () => {
    expect(row("downloads")?.best).toEqual([true, false]);
    expect(row("context")?.best).toEqual([true, false]);
    expect(row("fit")?.best).toEqual([true, false]);
  });
  it("marks nothing when values are equal", () => {
    expect(row("likes")?.best).toEqual([false, false]);
    expect(row("likes")?.differs).toBe(false);
  });
  it("has no beside row outside router mode", () => {
    expect(row("beside")).toBeUndefined();
  });
  it("judges fit beside loaded models", () => {
    const withLoaded = buildSpecRows([a, b], {
      ...ctx,
      beside: { loadedBytes: 12 * GB, gpuTotal: 16 * GB },
    });
    expect(withLoaded.find((r) => r.key === "beside")?.cells).toEqual([
      "No",
      "No",
    ]);
  });
});

describe("chart data", () => {
  const a = model("a", {}, [quant("Q4_K_M", 4 * GB), quant("Q8_0", 8 * GB)]);
  const b = model("b", { downloads: 0 }, [quant("Q5_K_M", 5 * GB)]);
  it("lists only quants some model has", () => {
    const rows = quantRows([a, b]);
    expect(rows.map((r) => r.quant)).toEqual(["Q4_K_M", "Q5_K_M", "Q8_0"]);
    expect(rows[1]).toEqual({ quant: "Q5_K_M", m1: 5 });
  });
  it("keeps zero counts drawable on a log axis", () => {
    expect(popularityPoints([b])[0]?.downloads).toBe(1);
  });
  it("builds need points in GB", () => {
    expect(needPoints([a])[0]?.need).toBeCloseTo(4 + 0.4 + 0.5);
  });
  it("shortens long names", () => {
    expect(shortName("x".repeat(40)).length).toBe(24);
  });
});

describe("sharedBenchmarks", () => {
  const score = (benchmark: string, value: number) => ({
    benchmark,
    task: null,
    value,
    verified: false,
    source: null,
  });
  const shared = sharedBenchmarks([
    {
      name: "a",
      scores: [score("MMLU", 70), score("MMLU", 72), score("GSM8K", 80)],
    },
    { name: "b", scores: [score("MMLU", 65)] },
  ]);
  it("keeps benchmarks two models report, with the best value", () => {
    expect(shared.map((s) => s.benchmark)).toEqual(["MMLU"]);
    expect(shared[0]?.scores.map((s) => s?.value)).toEqual([72, 65]);
  });
  it("builds chart rows", () => {
    expect(scoreRows(shared)).toEqual([{ benchmark: "MMLU", m0: 72, m1: 65 }]);
  });
  it("is empty when nothing is shared", () => {
    expect(
      sharedBenchmarks([
        { name: "a", scores: [score("X", 1)] },
        { name: "b", scores: [] },
      ]),
    ).toEqual([]);
  });
});
