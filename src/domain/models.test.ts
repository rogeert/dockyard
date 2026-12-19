import { describe, expect, it } from "vitest";
import {
  apiName,
  arrangeModels,
  formatAge,
  formatContext,
  type LocalModel,
  modelQuant,
  modelTitle,
  parseScanResult,
} from "./models";
import { ParseError } from "./parse";

const model = (over: Partial<LocalModel> = {}): LocalModel => ({
  id: "a.gguf",
  stem: "a",
  folder: "",
  files: [{ path: "a.gguf", size: 10 }],
  size: 10,
  modified: 0,
  shardTotal: null,
  complete: true,
  gguf: null,
  headerError: null,
  ...over,
});

describe("parseScanResult", () => {
  it("accepts what Rust sends", () => {
    const result = parseScanResult({
      root: "D:\\Models",
      models: [
        {
          id: "org/Q-00001-of-00002.gguf",
          stem: "Q",
          folder: "org",
          files: [
            { path: "org/Q-00001-of-00002.gguf", size: 5 },
            { path: "org/Q-00002-of-00002.gguf", size: 6 },
          ],
          size: 11,
          modified: 1_700_000_000,
          shardTotal: 2,
          complete: true,
          gguf: {
            architecture: "qwen3",
            name: null,
            sizeLabel: "235B",
            fileType: 10,
            contextLength: 32768,
          },
          headerError: null,
        },
      ],
      partials: [{ path: "x.gguf.part", size: 3, modified: 0 }],
    });
    expect(result.models[0]?.gguf?.contextLength).toBe(32768);
    expect(result.partials).toHaveLength(1);
  });

  it("rejects malformed data", () => {
    expect(() =>
      parseScanResult({ root: "x", models: [{}], partials: [] }),
    ).toThrow(ParseError);
    expect(() =>
      parseScanResult({ root: "x", models: [], partials: "no" }),
    ).toThrow(ParseError);
    expect(() =>
      parseScanResult({
        root: "x",
        models: [model({ files: [] })],
        partials: [],
      }),
    ).toThrow(ParseError);
  });
});

describe("modelQuant and modelTitle", () => {
  it("prefers the file name, then the header", () => {
    expect(
      modelQuant(
        model({ files: [{ path: "x/Qwen3-30B-UD-Q4_K_XL.gguf", size: 1 }] }),
      ),
    ).toBe("UD-Q4_K_XL");
    expect(
      modelQuant(
        model({
          files: [{ path: "custom.gguf", size: 1 }],
          gguf: {
            architecture: null,
            name: null,
            sizeLabel: null,
            fileType: 15,
            contextLength: null,
          },
        }),
      ),
    ).toBe("Q4_K_M");
    expect(modelQuant(model())).toBeNull();
  });

  it("uses the header name when present", () => {
    expect(modelTitle(model())).toBe("a");
    expect(
      modelTitle(
        model({
          gguf: {
            architecture: null,
            name: " Llama 3.2 ",
            sizeLabel: null,
            fileType: null,
            contextLength: null,
          },
        }),
      ),
    ).toBe("Llama 3.2");
  });
});

describe("arrangeModels", () => {
  const list = [
    model({ id: "1", stem: "beta", size: 5, modified: 30 }),
    model({
      id: "2",
      stem: "Alpha",
      size: 50,
      modified: 10,
      folder: "unsloth",
    }),
    model({
      id: "3",
      stem: "gamma-q8",
      size: 20,
      modified: 20,
      files: [{ path: "gamma-Q8_0.gguf", size: 20 }],
    }),
  ];

  it("sorts by name, size or recency", () => {
    expect(arrangeModels(list, "", "name").map((m) => m.id)).toEqual([
      "2",
      "1",
      "3",
    ]);
    expect(arrangeModels(list, "", "size").map((m) => m.id)).toEqual([
      "2",
      "3",
      "1",
    ]);
    expect(arrangeModels(list, "", "recent").map((m) => m.id)).toEqual([
      "1",
      "3",
      "2",
    ]);
  });

  it("filters on every word across name, folder and quantisation", () => {
    expect(arrangeModels(list, "unsloth", "name").map((m) => m.id)).toEqual([
      "2",
    ]);
    expect(arrangeModels(list, "q8_0 gamma", "name").map((m) => m.id)).toEqual([
      "3",
    ]);
    expect(arrangeModels(list, "nothing", "name")).toEqual([]);
  });
});

describe("formatting", () => {
  it("writes context lengths like model cards", () => {
    expect(formatContext(131072)).toBe("128K");
    expect(formatContext(40960)).toBe("40K");
    expect(formatContext(8000)).toBe("8K");
    expect(formatContext(512)).toBe("512");
  });

  it("writes ages relative to now", () => {
    const now = 1_700_000_000_000;
    expect(formatAge(now / 1000 - 30, now)).toBe("just now");
    expect(formatAge(now / 1000 - 3 * 86400, now)).toBe("3 days ago");
    expect(formatAge(now / 1000 - 86400, now)).toBe("yesterday");
  });
});

describe("apiName", () => {
  it("uses the stem, adding the folder when two models share it", () => {
    const a = { id: "x/m-Q4.gguf", stem: "m-Q4" };
    const b = { id: "y/m-Q4.gguf", stem: "m-Q4" };
    const c = { id: "z/[odd].gguf", stem: "[odd]" };
    expect(apiName(a, [a])).toBe("m-Q4");
    expect(apiName(a, [a, b])).toBe("x/m-Q4");
    expect(apiName(c, [c])).toBe("odd");
  });
});
