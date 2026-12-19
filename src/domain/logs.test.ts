import { describe, expect, it } from "vitest";
import {
  buildTimeline,
  countByLevel,
  emptyLogContext,
  emptyParseState,
  filterLogs,
  formatSpan,
  highlight,
  isPortInUse,
  listSources,
  NO_FILTER,
  type ParsedLog,
  parseLogLine,
  parseLogLines,
  windowLines,
} from "./logs";
import type { LogLine } from "./server";

let seq = 0;
function line(
  text: string,
  stream: LogLine["stream"] = "err",
  atMs = 1000,
): LogLine {
  seq += 1;
  return { seq, atMs, stream, text };
}

describe("parseLogLine", () => {
  it("strips the timestamp and the level letter", () => {
    const parsed = parseLogLine(
      line("0.00.365.909 I srv  server_run_r: starting server in router mode"),
      emptyLogContext(),
    );
    expect(parsed.level).toBe("info");
    expect(parsed.message).toBe(
      "srv server_run_r: starting server in router mode",
    );
    expect(parsed.sourceKey).toBe("server");
  });

  it("maps the spawn line's port to a model name for later lines", () => {
    const context = emptyLogContext();
    const spawn = parseLogLine(
      line(
        "0.14.073.872 I srv          load: spawning server instance with name=Qwen3-8B-Q6_K on port 52742",
      ),
      context,
    );
    expect(spawn.fields).toContainEqual({
      label: "Model",
      value: "Qwen3-8B-Q6_K",
    });
    const loading = parseLogLine(
      line(
        "[52742] 0.00.156.152 I srv    load_model: loading model 'C:\\models\\Qwen3-8B-Q6_K.gguf'",
      ),
      context,
    );
    expect(loading.sourceKey).toBe("model:Qwen3-8B-Q6_K");
    expect(loading.sourceLabel).toBe("Qwen3-8B-Q6_K");
    expect(loading.fields).toContainEqual({
      label: "File",
      value: "C:\\models\\Qwen3-8B-Q6_K.gguf",
    });
  });

  it("reads timing lines as requests with their fields", () => {
    const context = emptyLogContext();
    context.ports.set("52742", "Qwen3-8B-Q6_K");
    const parsed = parseLogLine(
      line(
        "[52742] 0.10.303.590 I slot print_timing: id  0 | task 0 | prompt eval time =     600.48 ms /    14 tokens (   42.89 ms per token,    23.31 tokens per second)",
      ),
      context,
    );
    expect(parsed.sourceKey).toBe("requests");
    expect(parsed.fields).toEqual([
      { label: "Phase", value: "Prompt" },
      { label: "Model", value: "Qwen3-8B-Q6_K" },
      { label: "Task", value: "0" },
      { label: "Time", value: "600.48 ms" },
      { label: "Tokens", value: "14" },
      { label: "Speed", value: "23.31 tok/s" },
      { label: "Per token", value: "42.89 ms" },
    ]);
  });

  it("takes W and E as warnings and errors", () => {
    const context = emptyLogContext();
    expect(parseLogLine(line("0.00.000.001 W srv slow"), context).level).toBe(
      "warn",
    );
    expect(parseLogLine(line("0.00.000.002 E srv broke"), context).level).toBe(
      "error",
    );
  });

  it("guesses a level for lines without a prefix", () => {
    const context = emptyLogContext();
    expect(parseLogLine(line("error: could not open"), context).level).toBe(
      "error",
    );
    expect(parseLogLine(line("warning: slow disk"), context).level).toBe(
      "warn",
    );
    expect(parseLogLine(line("hello"), context).level).toBe("info");
  });

  it("marks Dockyard's own lines and flags crashes", () => {
    const context = emptyLogContext();
    const ready = parseLogLine(
      line("Ready at http://127.0.0.1:8080", "dockyard"),
      context,
    );
    expect(ready.sourceKey).toBe("dockyard");
    expect(ready.level).toBe("info");
    const crash = parseLogLine(
      line("llama-server exited with code 1", "dockyard"),
      context,
    );
    expect(crash.level).toBe("error");
  });

  it("explains known errors", () => {
    const context = emptyLogContext();
    const port = parseLogLine(
      line("0.00.001.000 E srv couldn't bind HTTP server socket"),
      context,
    );
    expect(port.hint).toMatch(/port/);
    const memory = parseLogLine(
      line("0.00.001.000 E ggml failed to allocate CUDA0 buffer"),
      context,
    );
    expect(memory.hint).toMatch(/does not fit in memory/);
    const missing = parseLogLine(
      line("0.00.001.000 E srv model 'foo' not found"),
      context,
    );
    expect(missing.hint).toMatch(/model name/);
    const full = parseLogLine(
      line("0.00.001.000 E srv the request exceeds the available context size"),
      context,
    );
    expect(full.hint).toMatch(/context/);
  });

  it("gives no hint to plain information", () => {
    const parsed = parseLogLine(
      line("0.00.001.000 I srv n_ctx = 4096"),
      emptyLogContext(),
    );
    expect(parsed.hint).toBeNull();
  });
});

describe("isPortInUse", () => {
  it("recognises the usual wordings", () => {
    expect(isPortInUse("Address already in use")).toBe(true);
    expect(isPortInUse("Port 8080 is taken")).toBe(true);
    expect(isPortInUse("exited with code 1")).toBe(false);
  });
});

describe("parseLogLines", () => {
  it("reuses parsed lines by sequence number", () => {
    const lines = [line("a"), line("b")];
    const first = parseLogLines(lines, emptyParseState());
    const next = parseLogLines([...lines, line("c")], first);
    expect(next.lines[0]).toBe(first.lines[0]);
    expect(next.lines).toHaveLength(3);
  });

  it("forgets lines that left the buffer", () => {
    const lines = [line("a"), line("b")];
    const first = parseLogLines(lines, emptyParseState());
    const next = parseLogLines(lines.slice(1), first);
    expect(next.bySeq.size).toBe(1);
  });
});

function parsed(texts: [string, LogLine["stream"]?, number?][]): ParsedLog[] {
  const context = emptyLogContext();
  return texts.map(([text, stream, at]) =>
    parseLogLine(line(text, stream, at), context),
  );
}

describe("filtering", () => {
  const lines = parsed([
    ["0.00.000.001 I srv started"],
    ["0.00.000.002 W srv slow disk"],
    ["0.00.000.003 E srv broke"],
    ["Ready", "dockyard"],
  ]);

  it("filters by level, source and search", () => {
    expect(filterLogs(lines, { ...NO_FILTER, level: "error" })).toHaveLength(1);
    expect(
      filterLogs(lines, { ...NO_FILTER, source: "dockyard" }),
    ).toHaveLength(1);
    expect(filterLogs(lines, { ...NO_FILTER, query: " DISK " })).toHaveLength(
      1,
    );
  });

  it("counts levels for the other filters", () => {
    expect(countByLevel(lines, { ...NO_FILTER, source: "server" })).toEqual({
      all: 3,
      info: 1,
      warn: 1,
      error: 1,
    });
  });

  it("lists sources in a steady order", () => {
    const withModel = parsed([
      ["Ready", "dockyard"],
      [
        "0.00.000.001 I slot print_timing: id  0 | task 0 |  total time =  10.00 ms /  5 tokens",
      ],
      ["0.00.000.002 I srv started"],
    ]);
    expect(listSources(withModel).map((s) => s.key)).toEqual([
      "server",
      "requests",
      "dockyard",
    ]);
  });
});

describe("highlight", () => {
  it("marks every match, ignoring case", () => {
    expect(highlight("Load model, load it", "load")).toEqual([
      { text: "Load", hit: true },
      { text: " model, ", hit: false },
      { text: "load", hit: true },
      { text: " it", hit: false },
    ]);
  });

  it("returns the text whole without a query", () => {
    expect(highlight("abc", " ")).toEqual([{ text: "abc", hit: false }]);
  });
});

describe("buildTimeline", () => {
  it("colours buckets by their worst line and points at it", () => {
    const lines = parsed([
      ["0.00.000.001 I a", "err", 0],
      ["0.00.000.002 I b", "err", 10],
      ["0.00.000.003 E c", "err", 12],
      ["0.00.000.004 I d", "err", 100],
    ]);
    const buckets = buildTimeline(lines, 4);
    expect(buckets).toHaveLength(4);
    expect(buckets[0]?.worst).toBe("error");
    expect(buckets[0]?.firstNotableSeq).toBe(lines[2]?.seq);
    expect(buckets[0]?.count).toBe(3);
    expect(buckets[3]?.count).toBe(1);
    expect(buckets[1]?.count).toBe(0);
    expect(buckets[1]?.firstNotableSeq).toBeNull();
  });

  it("is empty without lines", () => {
    expect(buildTimeline([])).toEqual([]);
  });
});

describe("windowLines", () => {
  const many = parsed(
    Array.from({ length: 10 }, (_, i): [string] => [`0.00.000.00${i} I m${i}`]),
  );

  it("keeps the newest lines", () => {
    expect(windowLines(many, 4, null).map((l) => l.message)).toEqual([
      "m6",
      "m7",
      "m8",
      "m9",
    ]);
  });

  it("centres on an older line", () => {
    const anchor = many[2]?.seq ?? 0;
    const shown = windowLines(many, 4, anchor);
    expect(shown).toHaveLength(4);
    expect(shown.some((l) => l.seq === anchor)).toBe(true);
  });

  it("returns everything when it fits", () => {
    expect(windowLines(many, 50, null)).toHaveLength(10);
  });
});

describe("formatSpan", () => {
  it("picks a readable unit", () => {
    expect(formatSpan(5000)).toBe("5 s");
    expect(formatSpan(120_000)).toBe("2 min");
    expect(formatSpan(4_200_000)).toBe("1 h 10 min");
  });
});
