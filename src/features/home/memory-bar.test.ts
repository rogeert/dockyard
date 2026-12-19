import { describe, expect, it } from "vitest";
import { memoryCapacity, memorySegments } from "./memory-bar";

describe("memorySegments", () => {
  it("sizes each model against the capacity", () => {
    const out = memorySegments(
      [
        { id: "a", bytes: 50 },
        { id: "b", bytes: 25 },
      ],
      100,
    );
    expect(out).toEqual([
      { id: "a", percent: 50 },
      { id: "b", percent: 25 },
    ]);
  });
  it("skips unknown readings and never passes 100", () => {
    const out = memorySegments(
      [
        { id: "a", bytes: 80 },
        { id: "b", bytes: null },
        { id: "c", bytes: 80 },
      ],
      100,
    );
    expect(out.map((s) => s.id)).toEqual(["a", "c"]);
    expect(out.reduce((n, s) => n + s.percent, 0)).toBe(100);
  });
  it("draws nothing without a capacity", () => {
    expect(memorySegments([{ id: "a", bytes: 5 }], 0)).toEqual([]);
  });
});

describe("memoryCapacity", () => {
  it("prefers the cap", () => {
    expect(memoryCapacity(1024, 9)).toBe(1024 * 1024 * 1024);
  });
  it("falls back to the card, then to nothing", () => {
    expect(memoryCapacity(0, 9)).toBe(9);
    expect(memoryCapacity(0, null)).toBe(0);
  });
});
