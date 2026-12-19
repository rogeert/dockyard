import { describe, expect, it } from "vitest";
import type { DiscoverItem } from "./discover";
import {
  COVER_VARIANTS,
  coverVariant,
  pickForPc,
  qualityWord,
  suggestedFiles,
} from "./discover-pick";
import type { RepoInfo } from "./downloads";

function item(repo: string, fit: DiscoverItem["fit"]): DiscoverItem {
  return {
    repo,
    name: repo,
    kind: "chat",
    downloads: null,
    updated: null,
    parameters: null,
    likes: null,
    context: null,
    quant: null,
    fit,
    size: null,
  };
}

describe("pickForPc", () => {
  const items = [item("a/a", "none"), item("b/b", "split"), item("c/c", "gpu")];
  it("takes the first that fits without spilling", () => {
    expect(pickForPc(items, new Set())?.repo).toBe("c/c");
  });
  it("skips models the person has", () => {
    expect(
      pickForPc([...items, item("d/d", "ram")], new Set(["c/c"]))?.repo,
    ).toBe("d/d");
  });
  it("returns null when nothing fits", () => {
    expect(pickForPc(items.slice(0, 2), new Set())).toBeNull();
  });
});

describe("suggestedFiles", () => {
  const info: RepoInfo = {
    repo: "a/b",
    gated: false,
    files: [
      { path: "m-Q4_K_M.gguf", size: 4e9, sha256: "" },
      { path: "m-Q8_0.gguf", size: 20e9, sha256: "" },
    ],
    about: {
      downloads: 0,
      likes: 0,
      lastModified: null,
      licence: null,
      pipeline: null,
      parameters: null,
      architecture: null,
      contextLength: null,
      hasProjector: false,
    },
  };
  it("returns the best size that fits", () => {
    expect(suggestedFiles(info, { gpu: 12e9, ramFree: 8e9 })).toEqual([
      "m-Q4_K_M.gguf",
    ]);
  });
  it("is null for gated repositories and unknown hardware", () => {
    expect(
      suggestedFiles({ ...info, gated: true }, { gpu: 12e9, ramFree: 8e9 }),
    ).toBeNull();
    expect(suggestedFiles(info, null)).toBeNull();
  });
});

describe("qualityWord", () => {
  it("names the pips and clamps", () => {
    expect(qualityWord(3)).toBe("Good");
    expect(qualityWord(9)).toBe("Near original");
    expect(qualityWord(0)).toBe("Lowest");
  });
});

describe("coverVariant", () => {
  it("is stable and in range", () => {
    expect(coverVariant("Qwen/Qwen3-14B-GGUF")).toBe(
      coverVariant("Qwen/Qwen3-14B-GGUF"),
    );
    expect(coverVariant("x/y")).toBeLessThan(COVER_VARIANTS);
  });
});
