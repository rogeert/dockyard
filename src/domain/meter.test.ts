import { describe, expect, it } from "vitest";
import { meterPercent, meterText } from "./meter";

describe("meterPercent", () => {
  it("scales and clamps", () => {
    expect(meterPercent({ value: 8, max: 32 })).toBe(25);
    expect(meterPercent({ value: 50, max: 10 })).toBe(100);
    expect(meterPercent({ value: -1, max: 10 })).toBe(0);
  });

  it("treats unknown readings as empty", () => {
    expect(meterPercent({ value: null, max: 1 })).toBe(0);
    expect(meterPercent({ value: 5, max: 0 })).toBe(0);
  });
});

describe("meterText", () => {
  it("writes percentages and sizes briefly", () => {
    expect(meterText({ value: 42, display: "42", unit: "%" })).toBe("42%");
    expect(meterText({ value: 1, display: "12.4", unit: "of 32.0 GB" })).toBe(
      "12.4 GB",
    );
    expect(meterText({ value: 1, display: "80", unit: "GB free" })).toBe(
      "80 GB free",
    );
    expect(meterText({ value: null, display: "—", unit: "" })).toBe("—");
  });
});
