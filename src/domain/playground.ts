import { integer, ParseError, record, string } from "./parse";

/**
 * The Playground is a test bench: one conversation held in memory, gone when
 * Dockyard closes. Everything here is pure; the store feeds it events.
 */

export type PlaygroundEvent =
  | { kind: "reasoning"; text: string }
  | { kind: "delta"; text: string }
  | {
      kind: "done";
      promptTokens: number;
      generatedTokens: number;
      tokensPerSecond: number;
      durationMs: number;
    }
  | { kind: "error"; message: string };

function number(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ParseError(`${what} is not a number.`);
  }
  return value;
}

export function parsePlaygroundEvent(value: unknown): PlaygroundEvent {
  const raw = record(value, "A playground event");
  switch (raw.kind) {
    case "reasoning":
    case "delta":
      return { kind: raw.kind, text: string(raw.text, "The text") };
    case "done":
      return {
        kind: "done",
        promptTokens: integer(raw.promptTokens, "The prompt token count"),
        generatedTokens: integer(raw.generatedTokens, "The token count"),
        tokensPerSecond: number(raw.tokensPerSecond, "The speed"),
        durationMs: number(raw.durationMs, "The duration"),
      };
    case "error":
      return { kind: "error", message: string(raw.message, "The message") };
    default:
      throw new ParseError("A playground event has an unknown kind.");
  }
}

export type RequestMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type ReplyStats = {
  promptTokens: number;
  generatedTokens: number;
  tokensPerSecond: number;
  durationMs: number;
};

export type ReplyPhase =
  | { kind: "streaming" }
  | { kind: "done"; stats: ReplyStats }
  | { kind: "stopped" }
  | { kind: "error"; message: string };

export type PlaygroundMessage =
  | { id: number; role: "user"; text: string }
  | {
      id: number;
      role: "assistant";
      text: string;
      reasoning: string;
      /** When the request started, ms since 1970. */
      startedMs: number;
      /** How long it thought, once the answer began or the reply ended. */
      thoughtMs: number | null;
      /** The name the reply is shown under. */
      model: string;
      phase: ReplyPhase;
    };

export type Conversation = {
  messages: PlaygroundMessage[];
  nextId: number;
};

export const EMPTY_CONVERSATION: Conversation = { messages: [], nextId: 1 };

function newReply(
  id: number,
  model: string,
  now: number,
): PlaygroundMessage & { role: "assistant" } {
  return {
    id,
    role: "assistant",
    text: "",
    reasoning: "",
    startedMs: now,
    thoughtMs: null,
    model,
    phase: { kind: "streaming" },
  };
}

/** Adds what the person wrote and an empty reply that is waiting to stream. */
export function appendTurn(
  conversation: Conversation,
  text: string,
  model: string,
  now: number,
): Conversation {
  const { nextId } = conversation;
  return {
    messages: [
      ...conversation.messages,
      { id: nextId, role: "user", text },
      newReply(nextId + 1, model, now),
    ],
    nextId: nextId + 2,
  };
}

export function isStreaming(conversation: Conversation): boolean {
  const last = conversation.messages.at(-1);
  return last?.role === "assistant" && last.phase.kind === "streaming";
}

function updateLast(
  conversation: Conversation,
  change: (
    reply: PlaygroundMessage & { role: "assistant" },
  ) => PlaygroundMessage & { role: "assistant" },
): Conversation {
  const last = conversation.messages.at(-1);
  if (last?.role !== "assistant" || last.phase.kind !== "streaming") {
    return conversation;
  }
  return {
    ...conversation,
    messages: [...conversation.messages.slice(0, -1), change(last)],
  };
}

/** Marks when the thinking ended, once, if there was any. */
function settleThought(
  reply: PlaygroundMessage & { role: "assistant" },
  now: number,
): number | null {
  if (reply.thoughtMs !== null) return reply.thoughtMs;
  return reply.reasoning === "" ? null : Math.max(0, now - reply.startedMs);
}

/** Applies one streamed event to the reply in progress. */
export function applyEvent(
  conversation: Conversation,
  event: PlaygroundEvent,
  now: number,
): Conversation {
  return updateLast(conversation, (reply) => {
    switch (event.kind) {
      case "reasoning":
        return { ...reply, reasoning: reply.reasoning + event.text };
      case "delta":
        return {
          ...reply,
          text: reply.text + event.text,
          thoughtMs: settleThought(reply, now),
        };
      case "done":
        return {
          ...reply,
          thoughtMs: settleThought(reply, now),
          phase: {
            kind: "done",
            stats: {
              promptTokens: event.promptTokens,
              generatedTokens: event.generatedTokens,
              tokensPerSecond: event.tokensPerSecond,
              durationMs: event.durationMs,
            },
          },
        };
      case "error":
        return {
          ...reply,
          thoughtMs: settleThought(reply, now),
          phase: { kind: "error", message: event.message },
        };
    }
  });
}

/** Ends the reply in progress, keeping what has streamed so far. */
export function stopReply(
  conversation: Conversation,
  now: number,
): Conversation {
  return updateLast(conversation, (reply) => ({
    ...reply,
    thoughtMs: settleThought(reply, now),
    phase: { kind: "stopped" },
  }));
}

/** The text of the last thing the person sent, to try again. */
export function lastUserText(conversation: Conversation): string | null {
  const user = [...conversation.messages]
    .reverse()
    .find((m) => m.role === "user");
  return user?.text ?? null;
}

/**
 * Drops the reply at the end (failed, stopped or finished) and starts a fresh
 * one for the same message. Does nothing while a reply is streaming.
 */
export function retryLast(
  conversation: Conversation,
  model: string,
  now: number,
): Conversation {
  const last = conversation.messages.at(-1);
  if (last?.role !== "assistant" || last.phase.kind === "streaming") {
    return conversation;
  }
  const messages = conversation.messages.slice(0, -1);
  if (messages.at(-1)?.role !== "user") return conversation;
  return {
    messages: [...messages, newReply(conversation.nextId, model, now)],
    nextId: conversation.nextId + 1,
  };
}

/** The messages to send: finished and stopped replies count, failed ones do not. */
export function requestMessages(conversation: Conversation): RequestMessage[] {
  const out: RequestMessage[] = [];
  for (const message of conversation.messages) {
    if (message.role === "user") {
      out.push({ role: "user", content: message.text });
    } else if (
      (message.phase.kind === "done" || message.phase.kind === "stopped") &&
      message.text !== ""
    ) {
      out.push({ role: "assistant", content: message.text });
    }
  }
  return out;
}

/** "48 tokens/s · 64 tokens · 1.3 s", without the model name. */
export function formatReplyStats(stats: ReplyStats): string {
  const speed = `${Math.round(stats.tokensPerSecond)} tokens/s`;
  const count = `${stats.generatedTokens} ${stats.generatedTokens === 1 ? "token" : "tokens"}`;
  return [speed, count, formatSeconds(stats.durationMs)].join(" · ");
}

/** "1.3 s" under a minute, then "2m 05s". */
export function formatSeconds(ms: number): string {
  const seconds = Math.max(0, ms) / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}m ${String(whole % 60).padStart(2, "0")}s`;
}

/** "Thinking…" while it thinks, then "Thought for 3 s". */
export function thoughtLabel(
  thoughtMs: number | null,
  streaming: boolean,
): string {
  if (thoughtMs === null) return streaming ? "Thinking…" : "Thought";
  return `Thought for ${Math.max(1, Math.round(thoughtMs / 1000))} s`;
}

export type TextSegment = { kind: "text" | "code"; text: string };

/**
 * Splits text at ``` fences so code can be shown in monospace. A fence that
 * is still open (the answer is streaming) counts as code to the end.
 */
export function splitFences(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let kind: TextSegment["kind"] = "text";
  let buffer: string[] = [];
  const flush = () => {
    const joined = buffer.join("\n");
    if (joined !== "") segments.push({ kind, text: joined });
    buffer = [];
  };
  for (const line of text.split("\n")) {
    if (line.trimStart().startsWith("```")) {
      flush();
      kind = kind === "text" ? "code" : "text";
    } else {
      buffer.push(line);
    }
  }
  flush();
  return segments;
}
