import { describe, expect, it } from "vitest";
import {
  arrangeItems,
  bestChoice,
  type DiscoverItem,
  fitOf,
  formatContext,
  formatCount,
  formatParameters,
  initials,
  memoryNeeded,
  modelKind,
  qualityPips,
  sizeChoices,
} from "./discover";
import type { QuantOption } from "./downloads";

const GB = 1e9;

describe("modelKind", () => {
  it("reads the task first", () => {
    expect(modelKind({ repo: "a/b", pipeline: "feature-extraction" })).toBe(
      "embedding",
    );
    expect(modelKind({ repo: "a/b", pipeline: "image-text-to-text" })).toBe(
      "vision",
    );
    expect(modelKind({ repo: "a/b", pipeline: null, hasProjector: true })).toBe(
      "vision",
    );
  });
  it("finds code models by name or tag", () => {
    expect(modelKind({ repo: "u/Qwen3-Coder-30B-GGUF", pipeline: null })).toBe(
      "code",
    );
    expect(modelKind({ repo: "u/x", pipeline: null, tags: ["code"] })).toBe(
      "code",
    );
    expect(modelKind({ repo: "u/decoder-thing", pipeline: null })).toBe("chat");
  });
});

describe("fit", () => {
  const hw = { gpu: 16 * GB, ramFree: 20 * GB };
  it("keeps headroom on the GPU", () => {
    expect(fitOf(15.5 * GB, hw)).toBe("gpu");
    expect(fitOf(15.6 * GB, hw)).toBe("split");
    expect(fitOf(36.1 * GB, hw)).toBe("none");
  });
  it("judges by RAM alone without a GPU", () => {
    expect(fitOf(10 * GB, { gpu: null, ramFree: 12 * GB })).toBe("ram");
    expect(fitOf(13 * GB, { gpu: null, ramFree: 12 * GB })).toBe("none");
  });
  it("adds the projector and cache", () => {
    const need = memoryNeeded(10 * GB, true);
    expect(need.total).toBeCloseTo(10 * GB + 0.9 * GB + 1.5 * GB);
  });
});

function option(label: string, size: number, complete = true): QuantOption {
  return { key: label, label, size, complete, files: [] };
}

describe("bestChoice", () => {
  const hw = { gpu: 8 * GB, ramFree: 8 * GB };
  it("takes the largest that fits the GPU", () => {
    const choices = sizeChoices(
      [
        option("Q2_K", 2 * GB),
        option("Q4_K_M", 4 * GB),
        option("Q8_0", 9 * GB),
      ],
      hw,
      false,
    );
    expect(bestChoice(choices)?.option.label).toBe("Q4_K_M");
  });
  it("falls back to the smallest when nothing fits", () => {
    const choices = sizeChoices([option("Q4", 40 * GB)], hw, false);
    expect(bestChoice(choices)?.fit).toBe("none");
  });
  it("skips incomplete sets", () => {
    const choices = sizeChoices([option("Q4", 2 * GB, false)], hw, false);
    expect(bestChoice(choices)).toBeNull();
  });
});

describe("qualityPips", () => {
  it("maps quantisation names", () => {
    expect(qualityPips("IQ2_XS")).toBe(1);
    expect(qualityPips("Q3_K_M")).toBe(2);
    expect(qualityPips("UD-Q4_K_XL")).toBe(3);
    expect(qualityPips("Q6_K")).toBe(4);
    expect(qualityPips("Q8_0")).toBe(5);
    expect(qualityPips("BF16")).toBe(5);
  });
});

describe("formatting", () => {
  it("writes initials", () => {
    expect(initials("lmstudio-community")).toBe("LC");
    expect(initials("unsloth")).toBe("UN");
    expect(initials("")).toBe("?");
  });
  it("writes counts", () => {
    expect(formatCount(980)).toBe("980");
    expect(formatCount(1234)).toBe("1.2k");
    expect(formatCount(34_000)).toBe("34k");
    expect(formatCount(1_250_000)).toBe("1.3M");
    expect(formatParameters(8_030_000_000)).toBe("8.0 B");
    expect(formatParameters(null)).toBe("—");
    expect(formatContext(32768)).toBe("32k");
  });
});

describe("arrangeItems", () => {
  const item = (over: Partial<DiscoverItem>): DiscoverItem => ({
    repo: "a/b",
    name: "b",
    kind: "chat",
    downloads: null,
    updated: null,
    parameters: null,
    likes: null,
    context: null,
    quant: null,
    fit: null,
    size: null,
    ...over,
  });
  const items = [
    item({ repo: "a/none", fit: "none", downloads: 900 }),
    item({ repo: "a/unknown", downloads: 5 }),
    item({ repo: "a/gpu", fit: "gpu", downloads: 10, kind: "code" }),
  ];
  it("orders by fit, then downloads", () => {
    expect(arrangeItems(items, "all", "fit").map((i) => i.repo)).toEqual([
      "a/gpu",
      "a/none",
      "a/unknown",
    ]);
  });
  it("filters", () => {
    expect(arrangeItems(items, "fits", "downloads")).toHaveLength(1);
    expect(arrangeItems(items, "code", "downloads")[0]?.repo).toBe("a/gpu");
  });
  it("orders by downloads with unknown last", () => {
    expect(arrangeItems(items, "all", "downloads").map((i) => i.repo)).toEqual([
      "a/none",
      "a/gpu",
      "a/unknown",
    ]);
  });
});
