import { describe, expect, it } from "vitest";
import { buildCommandLines, formatCommand, presetDefaultLines } from "./launch";
import type { LaunchOptions } from "./settings";

const defaults: LaunchOptions = {
  contextSize: 0,
  gpuLayers: "auto",
  threads: 0,
  parallel: 0,
  flashAttention: "auto",
  extraArgs: [],
};

const base = {
  mode: "single",
  host: "127.0.0.1",
  port: 8080,
  maxLoaded: 2,
  memoryCapMib: 0,
  launch: defaults,
} as const;

describe("buildCommandLines", () => {
  it("builds the single model command like the Rust flag builder", () => {
    expect(buildCommandLines(base)).toEqual([
      "llama-server",
      "--model <models folder>/<model>.gguf",
      "--alias <model name>",
      "--host 127.0.0.1",
      "--port 8080",
      "--offline",
      "--log-colors off",
      "--flash-attn auto",
      "--n-gpu-layers auto",
    ]);
  });

  it("adds only the options that are set", () => {
    const lines = buildCommandLines({
      ...base,
      launch: {
        ...defaults,
        contextSize: 16384,
        gpuLayers: " ALL ",
        threads: 8,
        parallel: 2,
        flashAttention: "on",
        extraArgs: ["--jinja", "--chat-format", "a b"],
      },
    });
    expect(lines).toContain("--ctx-size 16384");
    expect(lines).toContain("--threads 8");
    expect(lines).toContain("--parallel 2");
    expect(lines).toContain("--n-gpu-layers all");
    expect(lines).toContain("--flash-attn on");
    expect(lines.at(-1)).toBe('--jinja --chat-format "a b"');
  });

  it("uses the preset and limits in router mode", () => {
    const lines = buildCommandLines({
      ...base,
      mode: "router",
      host: "0.0.0.0",
      memoryCapMib: 8192,
    });
    expect(lines.slice(1, 4)).toEqual([
      "--models-preset <preset file>",
      "--models-max 2",
      "--models-autoload",
    ]);
    expect(lines.some((l) => l.startsWith("--models-memory-margin"))).toBe(
      true,
    );
    expect(lines).toContain("--host 0.0.0.0");
    expect(lines.some((l) => l.startsWith("--model "))).toBe(false);
  });

  it("keeps context size and GPU layers out of the router command", () => {
    const lines = buildCommandLines({
      ...base,
      mode: "router",
      launch: { ...defaults, contextSize: 8192 },
    });
    expect(lines.some((l) => l.startsWith("--ctx-size"))).toBe(false);
    expect(lines.some((l) => l.startsWith("--n-gpu-layers"))).toBe(false);
  });

  it("adds the key file and idle unload after the other options", () => {
    const lines = buildCommandLines({
      ...base,
      launch: { ...defaults, threads: 4 },
      requireApiKey: true,
      idleUnloadMinutes: 10,
    });
    expect(lines.slice(-3)).toEqual([
      "--threads 4",
      "--api-key-file <key file>",
      "--sleep-idle-seconds 600",
    ]);
  });
});

describe("presetDefaultLines", () => {
  it("is empty for a single model", () => {
    expect(presetDefaultLines(base)).toEqual([]);
  });

  it("lists the shared section in router mode", () => {
    expect(
      presetDefaultLines({
        ...base,
        mode: "router",
        launch: { ...defaults, gpuLayers: "all", contextSize: 4096 },
      }),
    ).toEqual(["n-gpu-layers = all", "ctx-size = 4096"]);
  });
});

describe("formatCommand", () => {
  it("shows the shared preset section in router mode", () => {
    const text = formatCommand({ ...base, mode: "router" });
    expect(text).toContain("[*]\nn-gpu-layers = auto");
  });

  it("indents flags under the program", () => {
    expect(formatCommand(base).split("\n")[1]).toBe(
      "  --model <models folder>/<model>.gguf",
    );
  });
});
