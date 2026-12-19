import { describe, expect, it } from "vitest";
import { ParseError } from "./parse";
import {
  appendLogs,
  canStop,
  formatDuration,
  isBusy,
  type LogLine,
  logTone,
  parseServerConnection,
  parseServerEvent,
  parseServerStatus,
  startBlocker,
} from "./server";

const model = { id: "a.gguf", name: "A", host: "127.0.0.1", port: 8080 };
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
        model: { complete: true },
      }),
    ).toMatch(/not installed/);
    expect(
      startBlocker({
        binaryAvailable: true,
        status: { state: "stopping", model },
        model: { complete: true },
      }),
    ).toMatch(/Wait/);
    expect(
      startBlocker({ binaryAvailable: true, status: stopped, model: null }),
    ).toMatch(/Pick a model/);
    expect(
      startBlocker({
        binaryAvailable: true,
        status: stopped,
        model: { complete: false },
      }),
    ).toMatch(/missing parts/);
    expect(
      startBlocker({
        binaryAvailable: true,
        status: stopped,
        model: { complete: true },
      }),
    ).toBeNull();
  });
});
