import { describe, expect, it } from "vitest";
import type { LocalModel } from "./models";
import type { ServedModel, ServerStatus } from "./server";
import { buildModelRows, loadedCount } from "./server-models";

function model(id: string, complete = true): LocalModel {
  return {
    id,
    stem: id,
    folder: "",
    files: [],
    size: 1,
    modified: 0,
    lastUsed: null,
    shardTotal: null,
    complete,
    gguf: null,
    headerError: null,
  };
}

const router: ServedModel = { mode: "router", host: "127.0.0.1", port: 8080 };
const running = (m: ServedModel): ServerStatus => ({
  state: "running",
  model: m,
  sinceMs: 0,
  readyMs: 0,
});

describe("buildModelRows", () => {
  it("shows router load states and skips incomplete models", () => {
    const rows = buildModelRows({
      models: [model("a"), model("b"), model("c", false)],
      routerModels: [{ id: "a", alias: "a", state: "loaded", gpuMemory: 100 }],
      status: running(router),
      mode: "router",
    });
    expect(rows.map((r) => r.id)).toEqual(["a", "b"]);
    expect(rows[0]?.status).toEqual({ kind: "router", state: "loaded" });
    expect(rows[0]?.gpuMemory).toBe(100);
    expect(rows[1]?.status).toEqual({ kind: "router", state: "unloaded" });
    expect(loadedCount(rows)).toBe(1);
  });

  it("marks the served model in single mode", () => {
    const rows = buildModelRows({
      models: [model("a"), model("b")],
      routerModels: [],
      status: running({
        mode: "single",
        id: "b",
        name: "b",
        host: "127.0.0.1",
        port: 8080,
      }),
      mode: "single",
    });
    expect(rows.map((r) => r.status.kind)).toEqual(["available", "serving"]);
  });

  it("is offline while stopped", () => {
    const rows = buildModelRows({
      models: [model("a")],
      routerModels: [],
      status: { state: "stopped" },
      mode: "router",
    });
    expect(rows[0]?.status.kind).toBe("offline");
  });
});
