import { describe, expect, it } from "vitest";
import {
  appendTurn,
  applyEvent,
  type Conversation,
  EMPTY_CONVERSATION,
  formatReplyStats,
  formatSeconds,
  isStreaming,
  lastUserText,
  parsePlaygroundEvent,
  requestMessages,
  retryLast,
  splitFences,
  stopReply,
  thoughtLabel,
} from "./playground";

const done = {
  kind: "done" as const,
  promptTokens: 12,
  generatedTokens: 64,
  tokensPerSecond: 48.2,
  durationMs: 1300,
};

function started(): Conversation {
  return appendTurn(EMPTY_CONVERSATION, "Hello", "Qwen", 1000);
}

describe("parsePlaygroundEvent", () => {
  it("reads each kind", () => {
    expect(parsePlaygroundEvent({ kind: "delta", text: "a" })).toEqual({
      kind: "delta",
      text: "a",
    });
    expect(parsePlaygroundEvent({ kind: "reasoning", text: "b" }).kind).toBe(
      "reasoning",
    );
    expect(parsePlaygroundEvent({ ...done })).toEqual(done);
    expect(parsePlaygroundEvent({ kind: "error", message: "no" })).toEqual({
      kind: "error",
      message: "no",
    });
  });

  it("rejects what it does not know", () => {
    expect(() => parsePlaygroundEvent({ kind: "other" })).toThrow();
    expect(() => parsePlaygroundEvent({ kind: "delta" })).toThrow();
    expect(() => parsePlaygroundEvent("x")).toThrow();
  });
});

describe("conversation", () => {
  it("adds the question and a waiting reply", () => {
    const c = started();
    expect(c.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(isStreaming(c)).toBe(true);
  });

  it("streams text and finishes with stats", () => {
    let c = started();
    c = applyEvent(c, { kind: "delta", text: "Hi" }, 1100);
    c = applyEvent(c, { kind: "delta", text: " there" }, 1200);
    c = applyEvent(c, done, 2300);
    const reply = c.messages[1];
    expect(reply?.role === "assistant" && reply.text).toBe("Hi there");
    expect(isStreaming(c)).toBe(false);
    expect(reply?.role === "assistant" && reply.phase.kind).toBe("done");
  });

  it("times the thinking until the answer begins", () => {
    let c = started();
    c = applyEvent(c, { kind: "reasoning", text: "hmm" }, 1500);
    c = applyEvent(c, { kind: "delta", text: "A" }, 4000);
    c = applyEvent(c, { kind: "delta", text: "B" }, 9000);
    const reply = c.messages[1];
    expect(reply?.role === "assistant" && reply.thoughtMs).toBe(3000);
  });

  it("keeps the partial text when stopped, and ignores late events", () => {
    let c = started();
    c = applyEvent(c, { kind: "delta", text: "Par" }, 1100);
    c = stopReply(c, 1200);
    c = applyEvent(c, { kind: "delta", text: "tial" }, 1300);
    const reply = c.messages[1];
    expect(reply?.role === "assistant" && reply.text).toBe("Par");
    expect(reply?.role === "assistant" && reply.phase.kind).toBe("stopped");
  });

  it("records an error on the reply", () => {
    const c = applyEvent(started(), { kind: "error", message: "boom" }, 1100);
    const reply = c.messages[1];
    expect(reply?.role === "assistant" && reply.phase).toEqual({
      kind: "error",
      message: "boom",
    });
  });

  it("retries by replacing the last reply", () => {
    let c = applyEvent(started(), { kind: "error", message: "boom" }, 1100);
    c = retryLast(c, "Qwen", 2000);
    expect(c.messages).toHaveLength(2);
    expect(isStreaming(c)).toBe(true);
    expect(lastUserText(c)).toBe("Hello");
  });

  it("does not retry while streaming", () => {
    const c = started();
    expect(retryLast(c, "Qwen", 2000)).toBe(c);
  });

  it("sends finished and stopped replies, not failed ones", () => {
    let c = started();
    c = applyEvent(c, { kind: "delta", text: "Hi" }, 1100);
    c = applyEvent(c, done, 1200);
    c = appendTurn(c, "Again", "Qwen", 1300);
    c = applyEvent(c, { kind: "error", message: "x" }, 1400);
    expect(requestMessages(c)).toEqual([
      { role: "user", content: "Hello" },
      { role: "assistant", content: "Hi" },
      { role: "user", content: "Again" },
    ]);
  });
});

describe("formatting", () => {
  it("writes the stats line", () => {
    expect(
      formatReplyStats({
        promptTokens: 1,
        generatedTokens: 64,
        tokensPerSecond: 48.2,
        durationMs: 1300,
      }),
    ).toBe("48 tokens/s · 64 tokens · 1.3 s");
  });

  it("writes seconds and minutes", () => {
    expect(formatSeconds(1300)).toBe("1.3 s");
    expect(formatSeconds(125_000)).toBe("2m 05s");
  });

  it("labels the thinking", () => {
    expect(thoughtLabel(null, true)).toBe("Thinking…");
    expect(thoughtLabel(3200, false)).toBe("Thought for 3 s");
    expect(thoughtLabel(100, false)).toBe("Thought for 1 s");
  });
});

describe("splitFences", () => {
  it("separates code from text", () => {
    expect(splitFences("Before\n```ts\nlet a = 1;\n```\nAfter")).toEqual([
      { kind: "text", text: "Before" },
      { kind: "code", text: "let a = 1;" },
      { kind: "text", text: "After" },
    ]);
  });

  it("treats an open fence as code", () => {
    expect(splitFences("x\n```\nrun")).toEqual([
      { kind: "text", text: "x" },
      { kind: "code", text: "run" },
    ]);
  });

  it("returns plain text as one segment", () => {
    expect(splitFences("just words")).toEqual([
      { kind: "text", text: "just words" },
    ]);
  });
});
