import { describe, expect, it } from "vitest";
import { describeCrash } from "./crash";

const context = { where: "Models screen", version: "0.4.0" };

describe("describeCrash", () => {
  it("keeps an Error's message and puts its stack in the details", () => {
    const error = new Error("Cannot read the model list");
    const report = describeCrash(error, context);
    expect(report.message).toBe("Cannot read the model list");
    expect(report.details).toContain("Dockyard 0.4.0, Models screen");
    expect(report.details).toContain("Cannot read the model list");
    expect(report.details).toContain("crash.test.ts");
  });

  it("reads strings and objects with a message", () => {
    expect(describeCrash("boom", context).message).toBe("boom");
    expect(describeCrash({ message: "nope" }, context).message).toBe("nope");
  });

  it("falls back to a plain sentence for anything else", () => {
    for (const value of [undefined, null, 42, "", { code: 1 }]) {
      expect(describeCrash(value, context).message).toBe(
        "Dockyard ran into a problem it didn't expect.",
      );
    }
  });

  it("adds the component stack and copes with an unknown version", () => {
    const report = describeCrash(new Error("x"), {
      where: "the app",
      version: null,
      componentStack: "\n    at ModelList\n    at ModelsScreen",
    });
    expect(report.details).toContain("Dockyard (version unknown), the app");
    expect(report.details).toContain("Components:\nat ModelList");
  });
});
