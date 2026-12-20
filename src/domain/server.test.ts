import { describe, expect, it } from "vitest";
import { ParseError } from "./parse";
import {
  appendLogs,
  canStop,
  formatDuration,
  installLabel,
  isBusy,
  type LogLine,
  logTone,
  parseInstallEvent,
  parseServerConnection,
  parseServerEvent,
  parseServerStatus,
  requestStats,
  requestTimings,
  startBlocker,
} from "./server";

const model = {
  mode: "single",
  id: "a.gguf",
  name: "A",
  host: "127.0.0.1",
  port: 8080,
} as const;
const line = (
  seq: number,
  text = "x",
  stream: LogLine["stream"] = "out",
): LogLine => ({
  seq,
  atMs: 0,
  stream,
  text,
});

describe("parsing", () => {
  it("reads every status", () => {
    expect(parseServerStatus({ state: "stopped" })).toEqual({
      state: "stopped",
    });
    expect(
      parseServerStatus({ state: "running", model, sinceMs: 1, readyMs: 2 })
        .state,
    ).toBe("running");
    expect(
      parseServerStatus({ state: "crashed", model, message: "boom" }),
    ).toEqual({
      state: "crashed",
      model,
      message: "boom",
    });
    expect(() => parseServerStatus({ state: "exploded" })).toThrow(ParseError);
  });

  it("reads events and the first connection", () => {
    expect(parseServerEvent({ kind: "logs", lines: [line(1)] })).toEqual({
      kind: "logs",
      lines: [line(1)],
    });
    expect(
      parseServerConnection({
        status: { state: "stopped" },
        logs: [],
        models: [],
        binaryAvailable: false,
      }).binaryAvailable,
    ).toBe(false);
    expect(() =>
      parseServerEvent({ kind: "logs", lines: [{ seq: "1" }] }),
    ).toThrow(ParseError);
  });
});

describe("helpers", () => {
  it("knows when buttons wait", () => {
    expect(isBusy({ state: "starting", model, sinceMs: 0 })).toBe(true);
    expect(isBusy({ state: "stopped" })).toBe(false);
    expect(canStop({ state: "running", model, sinceMs: 0, readyMs: 0 })).toBe(
      true,
    );
    expect(canStop({ state: "crashed", model, message: "" })).toBe(false);
  });

  it("keeps a backlog that arrives after newer lines", () => {
    expect(
      appendLogs([line(5), line(6)], [line(1), line(2), line(5)], 10).map(
        (l) => l.seq,
      ),
    ).toEqual([1, 2, 5, 6]);
  });

  it("appends logs without repeats and within capacity", () => {
    const current = [line(1), line(2)];
    expect(
      appendLogs(current, [line(2), line(3)], 10).map((l) => l.seq),
    ).toEqual([1, 2, 3]);
    expect(
      appendLogs(current, [line(3), line(4)], 3).map((l) => l.seq),
    ).toEqual([2, 3, 4]);
  });

  it("colours lines by what they say", () => {
    expect(logTone(line(1, "load_tensors: failed to read"))).toBe("error");
    expect(logTone(line(1, "warning: n_ctx too small"))).toBe("warning");
    expect(logTone(line(1, "Stopping", "dockyard"))).toBe("dockyard");
  });

  it("formats durations", () => {
    expect(formatDuration(5_000)).toBe("5s");
    expect(formatDuration(125_000)).toBe("2m 05s");
    expect(formatDuration(3_840_000)).toBe("1h 04m");
  });
});

describe("startBlocker", () => {
  const stopped = { state: "stopped" } as const;
  it("explains why Start is unavailable", () => {
    expect(
      startBlocker({
        binaryAvailable: false,
        status: stopped,
        mode: "single",
        installed: 1,
        model: { complete: true },
      }),
    ).toMatch(/missing/);
    expect(
      startBlocker({
        binaryAvailable: true,
        status: { state: "stopping", model },
        mode: "single",
        installed: 1,
        model: { complete: true },
      }),
    ).toMatch(/Wait/);
    expect(
      startBlocker({
        binaryAvailable: true,
        status: stopped,
        mode: "single",
        installed: 1,
        model: null,
      }),
    ).toMatch(/Pick a model/);
    expect(
      startBlocker({
        binaryAvailable: true,
        status: stopped,
        mode: "single",
        installed: 1,
        model: { complete: false },
      }),
    ).toMatch(/missing parts/);
    expect(
      startBlocker({
        binaryAvailable: true,
        status: stopped,
        mode: "single",
        installed: 1,
        model: { complete: true },
      }),
    ).toBeNull();
  });

  it("needs only an installed model in router mode", () => {
    const input = {
      binaryAvailable: true,
      status: stopped,
      mode: "router",
      model: null,
    } as const;
    expect(startBlocker({ ...input, installed: 0 })).toMatch(/Download/);
    expect(startBlocker({ ...input, installed: 2 })).toBeNull();
  });
});

describe("requestTimings", () => {
  const at = (
    seq: number,
    text: string,
    stream: LogLine["stream"] = "err",
  ): LogLine => ({
    seq,
    atMs: seq * 1000,
    stream,
    text,
  });
  it("reads llama-server's timing lines, newest first, for this run only", () => {
    const logs = [
      at(
        1,
        "0.00.1 I slot print_timing: id  0 | task 7 | total time = 5.00 ms / 3 tokens",
      ),
      at(2, "Starting Qwen3 on port 8080", "dockyard"),
      at(
        3,
        "0.05.454 I slot print_timing: id  0 | task 0 | prompt eval time =     300.83 ms /    10 tokens (   30.08 ms per token,    33.24 tokens per second)",
      ),
      at(
        4,
        "0.05.454 I slot print_timing: id  0 | task 0 |        eval time =     861.18 ms /     8 tokens (  123.03 ms per token,     8.13 tokens per second)",
      ),
      at(
        5,
        "0.05.454 I slot print_timing: id  0 | task 0 |       total time =    1162.01 ms /    18 tokens",
      ),
      at(
        6,
        "0.06.000 I slot print_timing: id  1 | task 1 | prompt eval time =     10.00 ms /    4 tokens (   2.50 ms per token,    400.00 tokens per second)",
      ),
    ];
    expect(requestTimings(logs)).toEqual([
      {
        task: 0,
        model: null,
        atMs: 5000,
        promptTokens: 10,
        generatedTokens: 8,
        tokensPerSecond: 8.13,
        promptTokensPerSecond: 33.24,
        durationMs: 1162.01,
      },
    ]);
  });

  it("names the model in router mode, where task numbers repeat", () => {
    const logs = [
      at(1, "Starting all models on port 8080", "dockyard"),
      at(
        2,
        "0.14.07 I srv          load: spawning server instance with name=Qwen3-8B-Q6_K on port 52742",
      ),
      at(
        3,
        "[52742] 0.10.3 I slot print_timing: id  0 | task 0 |       total time =    1093.61 ms /    22 tokens",
      ),
      at(
        4,
        "0.30.66 I srv          load: spawning server instance with name=gemma-4 on port 52751",
      ),
      at(
        5,
        "[52751] 0.22.0 I slot print_timing: id  0 | task 0 |       total time =    4745.31 ms /    26 tokens",
      ),
    ];
    expect(requestTimings(logs).map((r) => r.model)).toEqual([
      "gemma-4",
      "Qwen3-8B-Q6_K",
    ]);
  });

  it("keeps requests apart when the next model reuses a port", () => {
    const logs = [
      at(1, "Starting all models on port 8080", "dockyard"),
      at(2, "load: spawning server instance with name=A on port 5000"),
      at(
        3,
        "[5000] I slot print_timing: id  0 | task 0 | total time = 1.00 ms / 2 tokens",
      ),
      at(4, "load: spawning server instance with name=B on port 5000"),
      at(
        5,
        "[5000] I slot print_timing: id  0 | task 0 | total time = 1.00 ms / 3 tokens",
      ),
    ];
    expect(requestTimings(logs).map((r) => r.model)).toEqual(["B", "A"]);
  });

  it("reads router models", () => {
    expect(
      parseServerEvent({
        kind: "models",
        models: [{ id: "a", alias: "A", state: "loaded", gpuMemory: 5 }],
      }),
    ).toEqual({
      kind: "models",
      models: [{ id: "a", alias: "A", state: "loaded", gpuMemory: 5 }],
    });
    expect(
      parseServerStatus({
        state: "stopping",
        model: { mode: "router", host: "h", port: 1 },
      }),
    ).toEqual({
      state: "stopping",
      model: { mode: "router", host: "h", port: 1 },
    });
  });
});

describe("installs", () => {
  it("parses progress and labels each state", () => {
    expect(
      parseInstallEvent({ state: "downloading", received: 50, total: 200 }),
    ).toEqual({ state: "downloading", received: 50, total: 200 });
    expect(parseInstallEvent({ state: "unpacking" })).toEqual({
      state: "unpacking",
    });
    expect(() => parseInstallEvent({ state: "nope" })).toThrow();
    expect(installLabel({ state: "idle" })).toBe("llama-server missing");
    expect(
      installLabel({ state: "downloading", received: 50, total: 200 }),
    ).toBe("Downloading llama-server 25%");
    expect(installLabel({ state: "downloading", received: 0, total: 0 })).toBe(
      "Downloading llama-server 0%",
    );
  });
});

describe("requestStats", () => {
  const request = (model: string | null, tps: number, out: number) => ({
    task: 0,
    model,
    atMs: 0,
    promptTokens: 10,
    generatedTokens: out,
    tokensPerSecond: tps,
    promptTokensPerSecond: 0,
    durationMs: 100,
  });
  it("averages speed over requests that generated text and counts per model", () => {
    const stats = requestStats([
      request("a", 40, 5),
      request("b", 60, 5),
      request("a", 0, 0),
    ]);
    expect(stats.count).toBe(3);
    expect(stats.averageTokensPerSecond).toBe(50);
    expect(stats.promptTokens).toBe(30);
    expect(stats.generatedTokens).toBe(10);
    expect(stats.byModel).toEqual([
      { model: "a", count: 2 },
      { model: "b", count: 1 },
    ]);
  });
  it("is all zeros with no requests", () => {
    expect(requestStats([]).averageTokensPerSecond).toBe(0);
  });
});
