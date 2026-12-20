import { describe, expect, it } from "vitest";
import {
  checkSummary,
  formatUpdateDate,
  parseModelUpdates,
  updateFor,
} from "./model-updates";
import { ParseError } from "./parse";

const raw = {
  checkedAt: 5,
  updates: [
    {
      modelId: "a/m.gguf",
      repo: "a/m-GGUF",
      files: [{ path: "m.gguf", size: 10, sha256: "ab" }],
      totalSize: 10,
      lastModified: "2026-12-01T00:00:00Z",
    },
  ],
};

describe("parseModelUpdates", () => {
  it("parses a result", () => {
    const parsed = parseModelUpdates(raw);
    expect(parsed.checkedAt).toBe(5);
    expect(parsed.updates[0]?.files[0]?.sha256).toBe("ab");
    expect(updateFor(parsed, "a/m.gguf")?.repo).toBe("a/m-GGUF");
    expect(updateFor(parsed, "x")).toBeNull();
  });
  it("accepts no check yet and no date", () => {
    const parsed = parseModelUpdates({
      checkedAt: null,
      updates: [{ ...raw.updates[0], lastModified: undefined }],
    });
    expect(parsed.checkedAt).toBeNull();
    expect(parsed.updates[0]?.lastModified).toBeUndefined();
  });
  it("rejects bad shapes", () => {
    expect(() => parseModelUpdates({ checkedAt: 1 })).toThrow(ParseError);
    expect(() =>
      parseModelUpdates({ checkedAt: 1, updates: [{ modelId: "a" }] }),
    ).toThrow(ParseError);
  });
});

describe("formatUpdateDate", () => {
  it("formats an ISO date and tolerates bad input", () => {
    expect(formatUpdateDate("2026-12-14T10:00:00Z")).toMatch(/Dec/);
    expect(formatUpdateDate(undefined)).toBeNull();
    expect(formatUpdateDate("nonsense")).toBeNull();
  });
});

describe("checkSummary", () => {
  it("counts updates", () => {
    expect(checkSummary(0)).toBe("Every model is up to date.");
    expect(checkSummary(1)).toBe("1 model has an update.");
    expect(checkSummary(3)).toBe("3 models have updates.");
  });
});
