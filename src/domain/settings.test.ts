import { describe, expect, it } from "vitest";
import { AppError, toAppError } from "./app-error";
import { ParseError } from "./parse";
import {
  countProblem,
  endpointUrl,
  gpuLayersProblem,
  isLoopback,
  joinArgs,
  parseSettings,
  portProblem,
  splitArgs,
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
      server: {
        host: "127.0.0.1",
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
