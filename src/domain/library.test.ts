import { describe, expect, it } from "vitest";
import type { DownloadInfo } from "./downloads";
import {
  apiNames,
  coverText,
  coverVariant,
  fitOnGpu,
  libraryHint,
  partialIsListed,
  pickSelected,
  playPlan,
  requestsFor,
} from "./library";
import type { LocalModel } from "./models";
import type { RequestTiming, RouterModel, ServerStatus } from "./server";

const GB = 1_000_000_000;

const model = (over: Partial<LocalModel> = {}): LocalModel => ({
  id: "a/m.gguf",
  stem: "m",
  folder: "a",
  files: [{ path: "a/m.gguf", size: 10 }],
  size: 10,
  modified: 0,
  shardTotal: null,
  complete: true,
  gguf: null,
  headerError: null,
  ...over,
});

const stopped: ServerStatus = { state: "stopped" };
const running = (served: "router" | string): ServerStatus => ({
  state: "running",
  model:
    served === "router"
      ? { mode: "router", host: "h", port: 1 }
      : { mode: "single", id: served, name: "x", host: "h", port: 1 },
  sinceMs: 0,
  readyMs: 0,
});
const entry = (state: RouterModel["state"]): RouterModel => ({
  id: "a/m.gguf",
  alias: "m",
  state,
  gpuMemory: null,
});

const base = {
  model: model(),
  state: { kind: "idle" } as const,
  status: stopped,
  routerModels: [],
  mode: "single" as const,
  binaryAvailable: true,
  installed: 1,
  modelPending: false,
};

describe("coverText", () => {
  it("splits the parameter count off the title", () => {
    expect(coverText(model({ stem: "Qwen3 8B" }))).toEqual({
      main: "Qwen3",
      sub: "8B",
    });
  });
  it("keeps trailing words with the size", () => {
    expect(coverText(model({ stem: "Qwen3-8B-Instruct" }))).toEqual({
      main: "Qwen3",
      sub: "8B Instruct",
    });
  });
  it("falls back to the whole title", () => {
    expect(coverText(model({ stem: "tinyllama" })).main).toBe("tinyllama");
  });
});

describe("coverVariant", () => {
  it("is stable and within range", () => {
    expect(coverVariant("a/b.gguf")).toBe(coverVariant("a/b.gguf"));
    expect([0, 1, 2, 3]).toContain(coverVariant("zzz"));
  });
});

describe("playPlan", () => {
  it("starts one model when stopped in single mode", () => {
    expect(playPlan(base)).toMatchObject({
      kind: "play",
      command: "start-single",
    });
  });
  it("starts the router when stopped in router mode", () => {
    expect(playPlan({ ...base, mode: "router" })).toMatchObject({
      kind: "play",
      command: "start-router",
    });
  });
  it("stops the single model it serves", () => {
    expect(playPlan({ ...base, status: running("a/m.gguf") })).toMatchObject({
      kind: "stop",
      command: "stop-server",
    });
  });
  it("replaces the single model another one is serving", () => {
    expect(playPlan({ ...base, status: running("other") })).toMatchObject({
      kind: "play",
      command: "start-single",
      label: "Replace x with m",
    });
  });
  it("waits while a single model is starting", () => {
    const status: ServerStatus = {
      state: "starting",
      model: { mode: "single", id: "other", name: "x", host: "h", port: 1 },
      sinceMs: 0,
    };
    expect(playPlan({ ...base, status }).kind).toBe("busy");
  });
  it("loads and unloads in router mode", () => {
    const status = running("router");
    expect(
      playPlan({ ...base, status, routerModels: [entry("unloaded")] }),
    ).toMatchObject({ kind: "play", command: "load" });
    expect(
      playPlan({ ...base, status, routerModels: [entry("loaded")] }),
    ).toMatchObject({ kind: "stop", command: "unload" });
    expect(
      playPlan({ ...base, status, routerModels: [entry("loading")] }).kind,
    ).toBe("busy");
    expect(playPlan({ ...base, status }).kind).toBe("blocked");
  });
  it("blocks broken models and a missing server binary", () => {
    expect(playPlan({ ...base, state: { kind: "incomplete" } }).kind).toBe(
      "blocked",
    );
    expect(playPlan({ ...base, binaryAvailable: false }).kind).toBe("blocked");
  });
  it("waits while the model is changing", () => {
    expect(playPlan({ ...base, modelPending: true }).kind).toBe("busy");
  });
});

describe("fitOnGpu", () => {
  it("fits when there is room to spare", () => {
    const fit = fitOnGpu({
      modelBytes: 6 * GB,
      loaded: false,
      gpuTotal: 12 * GB,
      gpuUsed: 1 * GB,
    });
    expect(fit.verdict).toBe("fits");
    expect(Math.round(fit.modelPercent)).toBe(50);
    expect(Math.round(fit.otherPercent)).toBe(8);
  });
  it("does not count a loaded model twice", () => {
    const fit = fitOnGpu({
      modelBytes: 6 * GB,
      loaded: true,
      gpuTotal: 12 * GB,
      gpuUsed: 7 * GB,
    });
    expect(Math.round(fit.otherPercent)).toBe(8);
    expect(fit.verdict).toBe("fits");
  });
  it("calls it tight, too big and unknown", () => {
    const at = (modelBytes: number, gpuTotal: number | null) =>
      fitOnGpu({ modelBytes, loaded: false, gpuTotal, gpuUsed: 0 }).verdict;
    expect(at(11 * GB, 12 * GB)).toBe("tight");
    expect(at(13 * GB, 12 * GB)).toBe("too-big");
    expect(at(1 * GB, null)).toBe("unknown");
  });
});

describe("requestsFor", () => {
  const request = (
    model: string | null,
    tps: number,
    atMs: number,
  ): RequestTiming => ({
    task: atMs,
    model,
    atMs,
    promptTokens: 1,
    generatedTokens: 1,
    tokensPerSecond: tps,
  });
  it("counts the requests by alias", () => {
    const result = requestsFor(
      [request("m", 40, 5), request("m", 50, 9), request("x", 90, 7)],
      "m",
      false,
    );
    expect(result).toEqual({ count: 2, averageSpeed: 45, lastAtMs: 9 });
  });
  it("gives unnamed requests to the single model served", () => {
    expect(requestsFor([request(null, 10, 1)], "m", true).count).toBe(1);
    expect(requestsFor([request(null, 10, 1)], "m", false).count).toBe(0);
  });
  it("reports no speed without requests", () => {
    expect(requestsFor([], "m", false).averageSpeed).toBeNull();
  });
});

describe("partialIsListed", () => {
  const download = (file: string, state: "running" | "done"): DownloadInfo => ({
    id: 1,
    repo: "r/x",
    file,
    folder: "x",
    files: [],
    total: 10,
    state:
      state === "done" ? { state } : { state, received: 1, bytesPerSecond: 1 },
  });
  const partial = { path: "x/q/model.gguf.part", size: 1, modified: 0 };
  it("matches a download by file name", () => {
    expect(
      partialIsListed(partial, [download("q/model.gguf", "running")]),
    ).toBe(true);
  });
  it("ignores finished downloads and other files", () => {
    expect(partialIsListed(partial, [download("q/model.gguf", "done")])).toBe(
      false,
    );
    expect(partialIsListed(partial, [download("other.gguf", "running")])).toBe(
      false,
    );
  });
});

describe("pickSelected", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("prefers the picked one, then a loaded one, then the first", () => {
    expect(pickSelected(items, "c", () => false)?.id).toBe("c");
    expect(pickSelected(items, "zzz", (i) => i.id === "b")?.id).toBe("b");
    expect(pickSelected(items, null, () => false)?.id).toBe("a");
    expect(pickSelected([], null, () => false)).toBeNull();
  });
});

describe("libraryHint", () => {
  it("follows the mode", () => {
    expect(libraryHint("router")).toContain("load");
    expect(libraryHint("single")).toContain("serve");
  });
});

describe("apiNames", () => {
  it("names models by stem and adds the folder for duplicates", () => {
    const a = model({ id: "x/m.gguf", stem: "m", folder: "x" });
    const b = model({ id: "y/m.gguf", stem: "m", folder: "y" });
    const c = model({ id: "z/n.gguf", stem: "n", folder: "z" });
    const names = apiNames([a, b, c]);
    expect(names.get("x/m.gguf")).toBe("x/m");
    expect(names.get("y/m.gguf")).toBe("y/m");
    expect(names.get("z/n.gguf")).toBe("n");
  });
});
