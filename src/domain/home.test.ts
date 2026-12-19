import { describe, expect, it } from "vitest";
import {
  freeSlots,
  greeting,
  headerLine,
  slotsLabel,
  summaryParts,
} from "./home";

describe("greeting", () => {
  it("follows the hour", () => {
    expect(greeting(8)).toBe("Good morning");
    expect(greeting(12)).toBe("Good afternoon");
    expect(greeting(19)).toBe("Good evening");
  });
});

describe("summaryParts", () => {
  it("describes a stopped server with nothing going on", () => {
    const parts = summaryParts({
      status: { state: "stopped" },
      loaded: 0,
      downloading: 0,
    });
    expect(parts.map((p) => p.text)).toEqual([
      "stopped",
      "nothing loaded",
      "no downloads",
    ]);
  });
  it("pluralises", () => {
    const parts = summaryParts({
      status: { state: "stopped" },
      loaded: 2,
      downloading: 1,
    });
    expect(parts[1].text).toBe("2 models loaded");
    expect(parts[2].text).toBe("1 download going");
  });
});

describe("headerLine", () => {
  it("leaves out what is unknown", () => {
    expect(headerLine(new Date(2026, 11, 19), null)).toBe(
      "Saturday, December 19",
    );
  });
});

describe("slots", () => {
  it("counts free slots only while running", () => {
    expect(freeSlots(true, 1, 3)).toBe(2);
    expect(freeSlots(false, 0, 3)).toBe(0);
    expect(freeSlots(true, 5, 3)).toBe(0);
  });
  it("labels slots", () => {
    expect(slotsLabel("single", true, 1, 3)).toBe("single model");
    expect(slotsLabel("router", true, 1, 3)).toBe("1 of 3 slots");
    expect(slotsLabel("router", false, 0, 3)).toBe("up to 3 at once");
  });
});
