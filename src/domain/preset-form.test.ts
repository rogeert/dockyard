import { describe, expect, it } from "vitest";
import {
  draftProblems,
  draftToPreset,
  EMPTY_DRAFT,
  presetToDraft,
  samePreset,
} from "./preset-form";

describe("draftProblems", () => {
  it("accepts a blank draft", () => {
    expect(draftProblems(EMPTY_DRAFT)).toEqual({});
  });

  it("accepts the limits", () => {
    expect(
      draftProblems({
        contextSize: "16777216",
        gpuLayers: "all",
        temperature: "2",
        topP: "1",
        topK: "1000000",
        minP: "0",
      }),
    ).toEqual({});
  });

  it("flags values outside the limits", () => {
    const problems = draftProblems({
      contextSize: "0",
      gpuLayers: "lots",
      temperature: "2.5",
      topP: "1.1",
      topK: "1000001",
      minP: "-1",
    });
    expect(Object.keys(problems).sort()).toEqual([
      "contextSize",
      "gpuLayers",
      "minP",
      "temperature",
      "topK",
      "topP",
    ]);
  });

  it("rejects text and decimals where whole numbers are needed", () => {
    expect(draftProblems({ ...EMPTY_DRAFT, topK: "4.5" }).topK).toBeDefined();
    expect(
      draftProblems({ ...EMPTY_DRAFT, temperature: "hot" }).temperature,
    ).toBeDefined();
  });
});

describe("draftToPreset", () => {
  it("leaves blank fields unset", () => {
    expect(draftToPreset({ ...EMPTY_DRAFT, temperature: "0.6" })).toEqual({
      temperature: 0.6,
    });
  });

  it("round-trips a preset", () => {
    const preset = {
      contextSize: 32768,
      gpuLayers: "auto",
      temperature: 0.6,
      topP: 0.95,
      topK: 20,
      minP: 0,
    };
    expect(draftToPreset(presetToDraft(preset))).toEqual(preset);
  });

  it("normalises GPU layers to lower case", () => {
    expect(draftToPreset({ ...EMPTY_DRAFT, gpuLayers: " ALL " })).toEqual({
      gpuLayers: "all",
    });
  });
});

describe("samePreset", () => {
  it("compares values", () => {
    expect(samePreset({ topK: 2 }, { topK: 2 })).toBe(true);
    expect(samePreset({ topK: 2 }, {})).toBe(false);
  });
});
