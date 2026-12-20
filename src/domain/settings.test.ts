import { describe, expect, it } from "vitest";
import { AppError, toAppError } from "./app-error";
import { ParseError } from "./parse";
import {
  countProblem,
  endpointUrl,
  gpuLayersProblem,
  IDLE_UNLOAD_CHOICES,
  idleUnloadLabel,
  isLoopback,
  joinArgs,
  parseSettings,
  portProblem,
  presetFor,
  splitArgs,
  withPreset,
} from "./settings";

const LAUNCH = {
  contextSize: 0,
  gpuLayers: "auto",
  threads: 0,
  parallel: 0,
  flashAttention: "auto",
  extraArgs: [],
} as const;

describe("launch option helpers", () => {
  it("splits and joins extra arguments", () => {
    expect(
      splitArgs('--temp 0.7  --system-prompt-file "C:\\my prompts\\a.txt"'),
    ).toEqual([
      "--temp",
      "0.7",
      "--system-prompt-file",
      "C:\\my prompts\\a.txt",
    ]);
    expect(splitArgs("   ")).toEqual([]);
    expect(joinArgs(["--x", "a b"])).toBe('--x "a b"');
  });

  it("checks counts and GPU layers", () => {
    expect(countProblem("", 10)).toBeNull();
    expect(countProblem("8", 10)).toBeNull();
    expect(countProblem("11", 10)).toMatch(/or less/);
    expect(countProblem("-1", 10)).toMatch(/whole number/);
    expect(gpuLayersProblem("all")).toBeNull();
    expect(gpuLayersProblem("33")).toBeNull();
    expect(gpuLayersProblem("most")).toMatch(/auto, all/);
  });
});

describe("parseSettings", () => {
  it("accepts what Rust sends", () => {
    expect(
      parseSettings({
        modelsDir: "C:\\Users\\me\\Documents\\Dockyard\\models",
        server: {
          host: "127.0.0.1",
          port: 8080,
          mode: "router",
          router: { maxLoaded: 2, memoryCapMib: 0 },
          launch: LAUNCH,
        },
      }),
    ).toEqual({
      modelsDir: "C:\\Users\\me\\Documents\\Dockyard\\models",
      general: {
        launchAtLogin: false,
        startServerOnOpen: false,
        idleUnloadMinutes: 0,
        checkModelUpdates: true,
      },
      modelPresets: {},
      server: {
        host: "127.0.0.1",
        requireApiKey: false,
        port: 8080,
        mode: "router",
        router: { maxLoaded: 2, memoryCapMib: 0 },
        launch: LAUNCH,
      },
    });
  });

  it("rejects the wrong shape", () => {
    expect(() => parseSettings(null)).toThrow(ParseError);
    expect(() => parseSettings({ modelsDir: "/m" })).toThrow(ParseError);
    expect(() =>
      parseSettings({ modelsDir: "/m", server: { host: "x", port: 8080.5 } }),
    ).toThrow(ParseError);
    expect(() =>
      parseSettings({ modelsDir: "/m", server: { host: "x", port: 70000 } }),
    ).toThrow(ParseError);
  });
});

describe("portProblem", () => {
  it("accepts usable ports", () => {
    expect(portProblem("8080")).toBeNull();
    expect(portProblem(" 65535 ")).toBeNull();
  });

  it("explains unusable ones", () => {
    expect(portProblem("")).toBe("Enter a number.");
    expect(portProblem("80a")).toBe("Enter a number.");
    expect(portProblem("80")).toMatch(/between 1024 and 65535/);
    expect(portProblem("70000")).toMatch(/between/);
  });
});

describe("isLoopback", () => {
  it("knows the loopback addresses", () => {
    expect(isLoopback("127.0.0.1")).toBe(true);
    expect(isLoopback("::1")).toBe(true);
    expect(isLoopback("0.0.0.0")).toBe(false);
  });
});

describe("toAppError", () => {
  it("keeps errors Rust sent", () => {
    const error = toAppError({ kind: "modelsFolder", message: "Gone." });
    expect(error).toBeInstanceOf(AppError);
    expect(error.kind).toBe("modelsFolder");
    expect(error.message).toBe("Gone.");
  });

  it("wraps anything else", () => {
    expect(toAppError("invalid args").kind).toBe("unknown");
    expect(toAppError({ kind: "made-up", message: "x" }).kind).toBe("unknown");
    expect(toAppError({ kind: "made-up", message: "x" }).message).toBe("x");
    expect(toAppError({ kind: "server", message: "Port busy" }).kind).toBe(
      "server",
    );
    expect(toAppError(42).message).toBe("Something went wrong.");
  });
});

describe("endpointUrl", () => {
  it("builds the base URL, bracketing IPv6", () => {
    expect(endpointUrl({ host: "127.0.0.1", port: 8080 })).toBe(
      "http://127.0.0.1:8080/v1",
    );
    expect(endpointUrl({ host: "::1", port: 9000 })).toBe(
      "http://[::1]:9000/v1",
    );
    expect(endpointUrl({ host: "0.0.0.0", port: 8080 })).toBe(
      "http://127.0.0.1:8080/v1",
    );
  });
});

describe("new settings fields", () => {
  const base = {
    modelsDir: "/m",
    server: {
      host: "127.0.0.1",
      port: 8080,
      mode: "single",
      router: { maxLoaded: 2, memoryCapMib: 0 },
      launch: {
        contextSize: 0,
        gpuLayers: "auto",
        threads: 0,
        parallel: 0,
        flashAttention: "auto",
        extraArgs: [],
      },
    },
  };
  it("gives old payloads the Rust defaults", () => {
    const s = parseSettings(base);
    expect(s.general).toEqual({
      launchAtLogin: false,
      startServerOnOpen: false,
      idleUnloadMinutes: 0,
      checkModelUpdates: true,
    });
    expect(s.server.requireApiKey).toBe(false);
    expect(s.modelPresets).toEqual({});
  });
  it("parses presets and general settings", () => {
    const s = parseSettings({
      ...base,
      general: { idleUnloadMinutes: 15, checkModelUpdates: false },
      modelPresets: {
        "a/m.gguf": { contextSize: 8192, gpuLayers: "all", topP: 0.9 },
      },
    });
    expect(s.general.idleUnloadMinutes).toBe(15);
    expect(s.general.checkModelUpdates).toBe(false);
    expect(presetFor(s, "a/m.gguf")).toEqual({
      contextSize: 8192,
      gpuLayers: "all",
      topP: 0.9,
    });
    expect(presetFor(s, "other")).toEqual({});
  });
  it("rejects wrong types", () => {
    expect(() =>
      parseSettings({ ...base, general: { launchAtLogin: 1 } }),
    ).toThrow(ParseError);
    expect(() =>
      parseSettings({ ...base, modelPresets: { a: { topK: 1.5 } } }),
    ).toThrow(ParseError);
  });
  it("sets and clears a preset", () => {
    const s = parseSettings(base);
    const set = withPreset(s, "a", { temperature: 0.7 });
    expect(presetFor(set, "a")).toEqual({ temperature: 0.7 });
    expect(set).not.toBe(s);
    expect(withPreset(set, "a", null).modelPresets).toEqual({});
    expect(withPreset(set, "a", {}).modelPresets).toEqual({});
  });
  it("labels idle choices", () => {
    expect(IDLE_UNLOAD_CHOICES.map((c) => c.minutes)).toEqual([
      0, 5, 10, 15, 30, 60,
    ]);
    expect(idleUnloadLabel(0)).toBe("Off");
    expect(idleUnloadLabel(120)).toBe("After 2 hours");
    expect(idleUnloadLabel(45)).toBe("After 45 minutes");
  });
});
