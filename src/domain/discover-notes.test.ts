import { describe, expect, it } from "vitest";
import type { DiscoverItem } from "./discover";
import { isWithinDays, itemNote } from "./discover-notes";
import type { DownloadInfo } from "./downloads";

const item: DiscoverItem = {
  repo: "a/b",
  name: "b",
  kind: "chat",
  downloads: 12_000,
  updated: null,
  parameters: 8_000_000_000,
  fit: null,
  size: null,
};
const now = Date.parse("2026-12-19T00:00:00Z");

describe("itemNote", () => {
  it("shows facts by default", () => {
    expect(itemNote(item, undefined, false, now)).toBe("8.0B, 12K downloads");
  });
  it("prefers the download, then the library", () => {
    const running: DownloadInfo = {
      id: 1,
      repo: "a/b",
      file: "f",
      folder: "",
      files: [],
      total: 100,
      queuePosition: null,
      state: { state: "running", received: 40, bytesPerSecond: 1 },
    };
    expect(itemNote(item, running, true, now)).toBe("Downloading 40%");
    expect(itemNote(item, undefined, true, now)).toBe("In your library");
    expect(
      itemNote(item, { ...running, state: { state: "done" } }, false, now),
    ).toBe("In your library");
  });
});

describe("isWithinDays", () => {
  it("compares dates", () => {
    expect(isWithinDays("2026-12-01T00:00:00Z", 31, now)).toBe(true);
    expect(isWithinDays("2026-10-01T00:00:00Z", 31, now)).toBe(false);
    expect(isWithinDays(null, 31, now)).toBe(false);
  });
});
