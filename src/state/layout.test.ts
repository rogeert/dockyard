import { describe, expect, it } from "vitest";
import { isSection, useLayout } from "./layout";

describe("layout", () => {
  it("opens on Browse and switches sections", () => {
    expect(useLayout.getState().section).toBe("browse");
    useLayout.getState().showSection("server");
    expect(useLayout.getState().section).toBe("server");
  });

  it("recognises only known sections", () => {
    expect(isSection("library")).toBe(true);
    expect(isSection("chat")).toBe(false);
    expect(isSection(3)).toBe(false);
  });
});
