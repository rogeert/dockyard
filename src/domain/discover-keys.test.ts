import { describe, expect, it } from "vitest";
import { isCompareKey, isSearchKey } from "./discover-keys";

const press = (over: Partial<Parameters<typeof isCompareKey>[0]>) => ({
  key: "e",
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...over,
});

describe("isCompareKey", () => {
  it("uses the platform modifier only", () => {
    expect(isCompareKey(press({ ctrlKey: true }), false)).toBe(true);
    expect(isCompareKey(press({ ctrlKey: true }), true)).toBe(false);
    expect(isCompareKey(press({ metaKey: true }), true)).toBe(true);
    expect(isCompareKey(press({}), false)).toBe(false);
  });
});

describe("isSearchKey", () => {
  it("ignores a slash typed into a field", () => {
    expect(isSearchKey(press({ key: "/" }), false)).toBe(true);
    expect(isSearchKey(press({ key: "/" }), true)).toBe(false);
    expect(isSearchKey(press({ key: "/", ctrlKey: true }), false)).toBe(false);
  });
});
