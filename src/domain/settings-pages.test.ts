import { describe, expect, it } from "vitest";
import { movePage } from "./settings-pages";

describe("movePage", () => {
  it("moves and stops at the ends", () => {
    expect(movePage("appearance", 1)).toBe("storage");
    expect(movePage("appearance", -1)).toBe("appearance");
    expect(movePage("about", 1)).toBe("about");
  });
});
