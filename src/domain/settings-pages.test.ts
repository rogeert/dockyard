import { describe, expect, it } from "vitest";
import { movePage } from "./settings-pages";

describe("movePage", () => {
  it("moves and stops at the ends", () => {
    expect(movePage("general", 1)).toBe("appearance");
    expect(movePage("general", -1)).toBe("general");
    expect(movePage("about", 1)).toBe("about");
  });
});
