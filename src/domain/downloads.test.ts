import { describe, expect, it } from "vitest";
import {
  defaultQuant,
  parseDownloadEvent,
  parseDownloads,
  parseRepoInfo,
  quantOptions,
  type RepoFile,
  receivedBytes,
  timeLeft,
} from "./downloads";
import { ParseError } from "./parse";

const f = (path: string, size: number): RepoFile => ({
  path,
  size,
  sha256: "a".repeat(64),
});

describe("quantOptions", () => {
  it("groups shards and sorts by size", () => {
    const options = quantOptions([
      f("Q8_0/M-Q8_0-00002-of-00002.gguf", 50),
      f("M-Q4_K_M.gguf", 40),
      f("Q8_0/M-Q8_0-00001-of-00002.gguf", 50),
      f("M-IQ2_XXS.gguf", 20),
    ]);
    expect(
      options.map((o) => [o.label, o.size, o.files.length, o.complete]),
    ).toEqual([
      ["IQ2_XXS", 20, 1, true],
      ["Q4_K_M", 40, 1, true],
      ["Q8_0", 100, 2, true],
    ]);
  });

  it("flags a split set with missing parts", () => {
    const [option] = quantOptions([f("M-Q8_0-00001-of-00003.gguf", 5)]);
    expect(option?.complete).toBe(false);
  });

  it("picks Q4_K_M first, then another 4-bit", () => {
    expect(
      defaultQuant(quantOptions([f("a-Q8_0.gguf", 9), f("a-Q4_K_M.gguf", 5)]))
        ?.label,
    ).toBe("Q4_K_M");
    expect(
      defaultQuant(quantOptions([f("a-Q8_0.gguf", 9), f("a-Q4_0.gguf", 5)]))
        ?.label,
    ).toBe("Q4_0");
    expect(defaultQuant([])).toBeNull();
  });
});

describe("parsing", () => {
  it("reads repository files and download events", () => {
    expect(
      parseRepoInfo({
        repo: "a/b",
        gated: false,
        files: [f("x.gguf", 1)],
        about: {
          downloads: 5,
          likes: 1,
          lastModified: null,
          licence: "mit",
          pipeline: null,
          parameters: 8_000_000_000,
          architecture: "qwen3",
          contextLength: 40960,
          hasProjector: false,
        },
      }).files,
    ).toHaveLength(1);
    const [download] = parseDownloadEvent({
      kind: "snapshot",
      downloads: [
        {
          id: 1,
          repo: "a/b",
          file: "x.gguf",
          folder: "a/b",
          files: [f("x.gguf", 10)],
          total: 10,
          state: { state: "running", received: 4, bytesPerSecond: 2 },
        },
      ],
    });
    expect(download && receivedBytes(download.state, download.total)).toBe(4);
    expect(download && timeLeft(download)).toBe("less than a minute left");
    expect(() => parseDownloadEvent({ kind: "other" })).toThrow(ParseError);
  });
});

describe("queuePosition", () => {
  const item = (extra: object) => ({
    id: 1,
    repo: "a/b",
    file: "f",
    folder: "",
    files: [],
    total: 1,
    state: { state: "queued" },
    ...extra,
  });
  it("parses a position or none", () => {
    expect(parseDownloads([item({ queuePosition: 2 })])[0]?.queuePosition).toBe(
      2,
    );
    expect(parseDownloads([item({})])[0]?.queuePosition).toBeNull();
  });
});
