import { describe, expect, it } from "vitest";
import {
  CONTEXT_CHOICES,
  choiceText,
  customStart,
  GPU_LAYER_CHOICES,
  selectedChoice,
} from "./flag-choices";

describe("selectedChoice", () => {
  it("selects the preset that matches the text", () => {
    expect(selectedChoice(CONTEXT_CHOICES, "", false)).toBe("Model");
    expect(selectedChoice(CONTEXT_CHOICES, "16384", false)).toBe("16K");
    expect(selectedChoice(GPU_LAYER_CHOICES, " ALL ", false)).toBe("All");
  });

  it("selects Custom for anything else", () => {
    expect(selectedChoice(CONTEXT_CHOICES, "12000", false)).toBe("Custom");
  });

  it("keeps Custom while it is open", () => {
    expect(selectedChoice(CONTEXT_CHOICES, "8192", true)).toBe("Custom");
  });
});

describe("choiceText and customStart", () => {
  it("returns the text a preset sets", () => {
    expect(choiceText(CONTEXT_CHOICES, "32K")).toBe("32768");
    expect(choiceText(CONTEXT_CHOICES, "Custom")).toBeNull();
  });

  it("empties the field when the old text was a preset", () => {
    expect(customStart(CONTEXT_CHOICES, "8192")).toBe("");
    expect(customStart(CONTEXT_CHOICES, "12000")).toBe("12000");
  });
});
