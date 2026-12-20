import { describe, expect, it } from "vitest";
import {
  type ChatSummary,
  cleanTitle,
  filterChats,
  formatChatTime,
  groupChats,
  parseChat,
  parseChatSummary,
  parseTurns,
  serializeTurns,
  titleFromMessage,
} from "./chats";
import { appendTurn, applyEvent, EMPTY_CONVERSATION } from "./playground";

const NOW = new Date(2026, 11, 20, 15, 0, 0).getTime();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function chat(id: string, updatedAt: number, title = id): ChatSummary {
  return {
    id,
    title,
    model: "Qwen3 14B",
    createdAt: updatedAt,
    updatedAt,
    turnCount: 2,
  };
}

describe("titles", () => {
  it("flattens and cuts the first message", () => {
    expect(titleFromMessage("  Hello\n\n  world ")).toBe("Hello world");
    const long = titleFromMessage("word ".repeat(30));
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long.endsWith("…")).toBe(true);
    expect(titleFromMessage("   ")).toBe("New chat");
  });

  it("accepts only titles Rust will keep", () => {
    expect(cleanTitle("  A  title ")).toBe("A title");
    expect(cleanTitle("   ")).toBeNull();
    expect(cleanTitle("x".repeat(201))).toBeNull();
  });
});

describe("turns", () => {
  it("round-trips a finished exchange", () => {
    let conversation = appendTurn(EMPTY_CONVERSATION, "Hi", "Qwen", 1000);
    conversation = applyEvent(
      conversation,
      { kind: "delta", text: "Hello" },
      1500,
    );
    conversation = applyEvent(
      conversation,
      {
        kind: "done",
        promptTokens: 3,
        generatedTokens: 5,
        tokensPerSecond: 40,
        durationMs: 800,
      },
      1800,
    );
    const back = parseTurns(
      JSON.parse(JSON.stringify(serializeTurns(conversation))),
      null,
    );
    expect(back.messages).toHaveLength(2);
    expect(back.messages[1]).toMatchObject({
      role: "assistant",
      text: "Hello",
      model: "Qwen",
    });
    expect(
      back.messages[1]?.role === "assistant" && back.messages[1].phase.kind,
    ).toBe("done");
  });

  it("saves a streaming reply as stopped, and drops one with no output", () => {
    const empty = appendTurn(EMPTY_CONVERSATION, "Hi", "Qwen", 0);
    expect(serializeTurns(empty)).toHaveLength(1);
    const partial = applyEvent(empty, { kind: "delta", text: "Hel" }, 10);
    const turns = serializeTurns(partial);
    expect(turns).toHaveLength(2);
    const back = parseTurns(turns, null);
    const last = back.messages.at(-1);
    expect(last?.role === "assistant" && last.phase.kind).toBe("stopped");
  });

  it("skips odd entries and gives a lone message a stopped reply", () => {
    const back = parseTurns(
      [
        null,
        7,
        { role: "system", text: "x" },
        { role: "user", text: "Hi" },
        { role: "assistant" },
      ],
      "Llama",
    );
    expect(back.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    const reply = back.messages[1];
    expect(reply?.role === "assistant" && reply.model).toBe("Llama");
    expect(reply?.role === "assistant" && reply.phase.kind).toBe("stopped");
    expect(back.nextId).toBe(3);
  });
});

describe("parsing", () => {
  it("reads a summary and tolerates a missing model", () => {
    expect(
      parseChatSummary({
        id: "a",
        title: "T",
        model: null,
        createdAt: 1,
        updatedAt: 2,
        turnCount: 4,
      }),
    ).toMatchObject({ model: null, turnCount: 4 });
    expect(() => parseChatSummary({ id: "a" })).toThrow();
  });

  it("reads a chat whose turns are missing", () => {
    expect(
      parseChat({ id: "a", title: "T", model: "M", createdAt: 1, updatedAt: 2 })
        .turns,
    ).toEqual([]);
  });
});

describe("grouping", () => {
  it("splits by calendar day, newest first", () => {
    const groups = groupChats(
      [
        chat("a", NOW - HOUR),
        chat("b", NOW - DAY),
        chat("c", NOW - 4 * DAY),
        chat("d", NOW - 30 * DAY),
      ],
      NOW,
    );
    expect(groups.map((g) => g.label)).toEqual([
      "Today",
      "Yesterday",
      "Previous 7 days",
      "Older",
    ]);
  });

  it("leaves empty groups out", () => {
    expect(groupChats([chat("a", NOW)], NOW).map((g) => g.label)).toEqual([
      "Today",
    ]);
    expect(groupChats([], NOW)).toEqual([]);
  });
});

describe("filter and time", () => {
  it("matches title or model, ignoring case", () => {
    const list = [chat("a", NOW, "Merge intervals"), chat("b", NOW, "Poem")];
    expect(filterChats(list, "MERGE").map((c) => c.id)).toEqual(["a"]);
    expect(filterChats(list, "qwen")).toHaveLength(2);
    expect(filterChats(list, "  ")).toHaveLength(2);
  });

  it("writes recent times relatively and older ones as dates", () => {
    expect(formatChatTime(NOW - 10_000, NOW)).toBe("Just now");
    expect(formatChatTime(NOW - 12 * 60_000, NOW)).toBe("12 min ago");
    expect(formatChatTime(NOW - 3 * HOUR, NOW)).toBe("3 h ago");
    expect(formatChatTime(NOW - 3 * DAY, NOW)).toMatch(/^[A-Z][a-z]{2}$/);
    expect(formatChatTime(NOW - 30 * DAY, NOW)).toBe("Nov 20");
  });
});
