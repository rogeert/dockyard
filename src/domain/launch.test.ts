import { describe, expect, it } from "vitest";
import { buildCommandLines, formatCommand } from "./launch";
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
      "--n-gpu-layers auto",
      "--flash-attn auto",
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
});

describe("formatCommand", () => {
  it("indents flags under the program", () => {
    expect(formatCommand(base).split("\n")[1]).toBe(
      "  --model <models folder>/<model>.gguf",
    );
  });
});
