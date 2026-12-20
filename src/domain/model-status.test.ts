import { describe, expect, it } from "vitest";
import { isHeld, modelNote, modelStatus, noteTone } from "./model-status";
import type { LocalModel } from "./models";
import type { RouterModel, ServerStatus } from "./server";

const model: LocalModel = {
  id: "a/m.gguf",
  stem: "m",
  folder: "a",
  files: [{ path: "a/m.gguf", size: 10 }],
  size: 10,
  modified: 0,
  lastUsed: null,
  shardTotal: null,
  complete: true,
  gguf: null,
  headerError: null,
};
const stopped: ServerStatus = { state: "stopped" };
const single = (id: string, state: "running" | "starting"): ServerStatus =>
  state === "running"
    ? {
        state,
        model: { mode: "single", id, name: "x", host: "h", port: 1 },
        sinceMs: 0,
        readyMs: 0,
      }
    : {
        state,
        model: { mode: "single", id, name: "x", host: "h", port: 1 },
        sinceMs: 0,
      };
const entry = (
  state: RouterModel["state"],
  gpuMemory: number | null = null,
): RouterModel => ({
  id: model.id,
  alias: "m",
  state,
  gpuMemory,
});

describe("modelStatus", () => {
  it("flags broken files before anything else", () => {
    expect(modelStatus({ ...model, complete: false }, stopped, []).kind).toBe(
      "incomplete",
    );
    expect(
      modelStatus({ ...model, headerError: "bad" }, stopped, []).kind,
    ).toBe("unreadable");
  });

  it("follows the served model in single mode", () => {
    expect(modelStatus(model, single(model.id, "running"), []).kind).toBe(
      "loaded",
    );
    expect(modelStatus(model, single(model.id, "starting"), []).kind).toBe(
      "loading",
    );
    expect(modelStatus(model, single("other", "running"), []).kind).toBe(
      "idle",
    );
  });

  it("uses the router's list otherwise", () => {
    expect(modelStatus(model, stopped, [entry("loaded", 5)])).toEqual({
      kind: "loaded",
      gpuMemory: 5,
    });
    expect(modelStatus(model, stopped, [entry("sleeping")]).kind).toBe(
      "asleep",
    );
    expect(modelStatus(model, stopped, [entry("failed")]).kind).toBe("idle");
    expect(modelStatus(model, stopped, []).kind).toBe("idle");
  });
});

describe("notes", () => {
  it("says what is held and what is wrong", () => {
    expect(modelNote(model, { kind: "loaded", gpuMemory: 2_000_000_000 })).toBe(
      "Loaded · 2.00 GB GPU memory",
    );
    expect(modelNote(model, { kind: "loading" })).toBe("Loading…");
    expect(
      modelNote(
        { ...model, complete: false, shardTotal: 3 },
        { kind: "incomplete" },
      ),
    ).toBe("Missing parts, 1 of 3");
    expect(modelNote(model, { kind: "idle" })).toBe("a");
  });

  it("tones and held", () => {
    expect(isHeld({ kind: "asleep" })).toBe(true);
    expect(isHeld({ kind: "idle" })).toBe(false);
    expect(noteTone({ kind: "incomplete" })).toBe("warning");
    expect(noteTone({ kind: "loading" })).toBe("success");
    expect(noteTone({ kind: "idle" })).toBe("muted");
  });
});
