import { describe, expect, it } from "vitest";
import { parseQuantisation, parseShard } from "./gguf-name";

describe("parseShard", () => {
  it("reads split model names", () => {
    expect(parseShard("Qwen3-32B-Q8_0-00002-of-00003.gguf")).toEqual({
      stem: "Qwen3-32B-Q8_0",
      index: 2,
      total: 3,
    });
  });

  it("ignores single files and impossible numbering", () => {
    expect(parseShard("llama-3.2-3b-q4_k_m.gguf")).toBeNull();
    expect(parseShard("x-00004-of-00003.gguf")).toBeNull();
    expect(parseShard("x-00000-of-00003.gguf")).toBeNull();
    expect(parseShard("x-00001-of-00001.gguf")).toBeNull();
    expect(parseShard("x-00001-of-00003.gguf.part")).toBeNull();
  });
});

describe("parseQuantisation", () => {
  it.each([
    ["Llama-3.2-3B-Instruct-Q4_K_M.gguf", "Q4_K_M"],
    ["qwen2.5-7b-instruct-q8_0.gguf", "Q8_0"],
    ["gemma-3-27b-it-IQ3_XXS.gguf", "IQ3_XXS"],
    ["Mistral-Small-24B.BF16.gguf", "BF16"],
    ["gpt-oss-20b-MXFP4.gguf", "MXFP4"],
    ["Qwen3-30B-A3B-UD-Q4_K_XL.gguf", "UD-Q4_K_XL"],
    ["Qwen3-235B-A22B-Q2_K-00001-of-00002.gguf", "Q2_K"],
    ["phi-4-IQ4_NL.gguf", "IQ4_NL"],
    ["model-f16.gguf", "F16"],
  ])("finds the quantisation in %s", (name, expected) => {
    expect(parseQuantisation(name)).toBe(expected);
  });

  it("returns null when the name does not say", () => {
    expect(parseQuantisation("my-finetune.gguf")).toBeNull();
    expect(parseQuantisation("Q4-notes.txt-ish")).toBeNull();
  });
});
