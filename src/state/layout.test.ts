import { describe, expect, it } from "vitest";
import { useLayout } from "./layout";

describe("layout", () => {
  it("opens on Home and switches sections", () => {
    expect(useLayout.getState().section).toBe("home");
    useLayout.getState().showSection("models");
    expect(useLayout.getState().section).toBe("models");
  });
});
