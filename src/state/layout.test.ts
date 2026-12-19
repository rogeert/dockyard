import { describe, expect, it } from "vitest";
import { useLayout } from "./layout";

describe("layout", () => {
  it("opens on the Library and switches sections", () => {
    expect(useLayout.getState().section).toBe("library");
    useLayout.getState().showSection("discover");
    expect(useLayout.getState().section).toBe("discover");
  });
});
