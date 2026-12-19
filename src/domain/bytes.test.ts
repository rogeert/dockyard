import { describe, expect, it } from "vitest";
import { formatBytes } from "./bytes";

describe("formatBytes", () => {
  it.each([
    [0, "0 B"],
    [999, "999 B"],
    [1000, "1.00 KB"],
    [1536, "1.54 KB"],
    [4_368_438_912, "4.37 GB"],
    [12_500_000_000, "12.5 GB"],
    [999_960_000, "1.00 GB"],
    [250_000_000_000, "250 GB"],
    [3_200_000_000_000, "3.20 TB"],
  ])("formats %d as %s", (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected);
  });

  it("shows a dash for values that are not sizes", () => {
    expect(formatBytes(-1)).toBe("—");
    expect(formatBytes(Number.NaN)).toBe("—");
  });
});
