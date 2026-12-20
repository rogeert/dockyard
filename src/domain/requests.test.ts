import { describe, expect, it } from "vitest";
import {
  ALL_MODELS,
  busiestModel,
  compactCount,
  filterRequests,
  formatRequestDuration,
  formatSpeed,
  modelKey,
  pageOf,
  requestModelChoices,
} from "./requests";
import { type RequestTiming, requestStats } from "./server";

function request(model: string | null, task: number): RequestTiming {
  return {
    task,
    model,
    atMs: task * 1000,
    promptTokens: 10,
    generatedTokens: 20,
    tokensPerSecond: 30,
    promptTokensPerSecond: 100,
    durationMs: 900,
  };
}

const sample = [request("a", 1), request("b", 2), request("a", 3)];

describe("filterRequests", () => {
  it("keeps everything for all models", () => {
    expect(filterRequests(sample, ALL_MODELS)).toHaveLength(3);
  });

  it("keeps one model's requests in order", () => {
    expect(filterRequests(sample, "a").map((r) => r.task)).toEqual([1, 3]);
  });

  it("finds unnamed requests by the served key", () => {
    const rows = [request(null, 1), request("a", 2)];
    expect(filterRequests(rows, modelKey(null))).toHaveLength(1);
  });
});

describe("busiestModel and choices", () => {
  it("names the model with most requests", () => {
    expect(busiestModel(requestStats(sample), null)).toEqual({
      name: "a",
      count: 2,
    });
  });

  it("is null without requests", () => {
    expect(busiestModel(requestStats([]), null)).toBeNull();
  });

  it("uses the served model's name for unattributed requests", () => {
    const choices = requestModelChoices(
      requestStats([request(null, 1)]),
      "qwen",
    );
    expect(choices[0]?.name).toBe("qwen");
  });
});

describe("formatting", () => {
  it("shortens big counts", () => {
    expect(compactCount(950)).toBe("950");
    expect(compactCount(12_345)).toBe("12.3k");
    expect(compactCount(2_500_000)).toBe("2.5M");
  });

  it("formats durations", () => {
    expect(formatRequestDuration(0)).toBe("—");
    expect(formatRequestDuration(850)).toBe("850 ms");
    expect(formatRequestDuration(4200)).toBe("4.2 s");
    expect(formatRequestDuration(65_000)).toBe("1m 05s");
  });

  it("formats speed", () => {
    expect(formatSpeed(0)).toBe("—");
    expect(formatSpeed(41.234)).toBe("41.2");
  });
});

describe("pageOf", () => {
  it("shows a slice and counts the rest", () => {
    const page = pageOf([1, 2, 3, 4, 5], 2);
    expect(page.visible).toEqual([1, 2]);
    expect(page.remaining).toBe(3);
  });

  it("never reports negative remaining", () => {
    expect(pageOf([1], 5).remaining).toBe(0);
  });
});
