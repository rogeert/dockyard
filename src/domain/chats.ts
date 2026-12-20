import { integer, isRecord, ParseError, record, string } from "./parse";
import type { Conversation, PlaygroundMessage, ReplyPhase } from "./playground";

/**
 * Saved Playground chats. Rust keeps each chat as a file and treats the turns
 * as opaque; this module owns their shape, and reads old or odd entries
 * without failing the whole chat.
 */

export type ChatSummary = {
  id: string;
  title: string;
  /** The model that last answered, as shown in the Playground. */
  model: string | null;
  createdAt: number;
  updatedAt: number;
  turnCount: number;
};

export type Chat = {
  id: string;
  title: string;
  model: string | null;
  createdAt: number;
  updatedAt: number;
  turns: unknown[];
};

/** A chat read from disk, ready to show. */
export type LoadedChat = {
  id: string;
  title: string;
  model: string | null;
  createdAt: number;
  conversation: Conversation;
};

export const TITLE_MAX = 60;
/** The longest title Rust accepts. */
export const TITLE_LIMIT = 200;
export const NEW_CHAT_TITLE = "New chat";

export function parseChatSummary(value: unknown): ChatSummary {
  const raw = record(value, "A chat");
  return {
    id: string(raw.id, "The chat id"),
    title: string(raw.title, "The chat title"),
    model: typeof raw.model === "string" ? raw.model : null,
    createdAt: integer(raw.createdAt, "The creation time"),
    updatedAt: integer(raw.updatedAt, "The update time"),
    turnCount: integer(raw.turnCount, "The turn count"),
  };
}

export function parseChatSummaries(value: unknown): ChatSummary[] {
  if (!Array.isArray(value)) throw new ParseError("The chats are not a list.");
  return value.map(parseChatSummary);
}

export function parseChat(value: unknown): Chat {
  const raw = record(value, "A chat");
  const summary = parseChatSummary({ ...raw, turnCount: 0 });
  return {
    id: summary.id,
    title: summary.title,
    model: summary.model,
    createdAt: summary.createdAt,
    updatedAt: summary.updatedAt,
    turns: Array.isArray(raw.turns) ? raw.turns : [],
  };
}

/** A new chat id: lowercase letters, digits and hyphens, as Rust requires. */
export function newChatId(): string {
  return crypto.randomUUID();
}

/** The first message, flattened to one line and cut to a short title. */
export function titleFromMessage(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat === "") return NEW_CHAT_TITLE;
  if (flat.length <= TITLE_MAX) return flat;
  return `${flat.slice(0, TITLE_MAX - 1).trimEnd()}…`;
}

export function titleFromConversation(conversation: Conversation): string {
  const first = conversation.messages.find((m) => m.role === "user");
  return first ? titleFromMessage(first.text) : NEW_CHAT_TITLE;
}

/** A title the person typed: trimmed, 1 to 200 characters, else null. */
export function cleanTitle(input: string): string | null {
  const title = input.replace(/\s+/g, " ").trim();
  if (title === "" || title.length > TITLE_LIMIT) return null;
  return title;
}

/** The model that answered last, to show beside the chat. */
export function lastModel(conversation: Conversation): string | null {
  for (let i = conversation.messages.length - 1; i >= 0; i -= 1) {
    const message = conversation.messages[i];
    if (message?.role === "assistant" && message.model !== "") {
      return message.model;
    }
  }
  return null;
}

/**
 * The turns as plain JSON. A reply still streaming is saved as stopped, and
 * one that has said nothing yet is left out, so a crash never leaves a spinner.
 */
export function serializeTurns(conversation: Conversation): unknown[] {
  const turns: unknown[] = [];
  for (const message of conversation.messages) {
    if (message.role === "user") {
      turns.push({ role: "user", text: message.text });
      continue;
    }
    const streaming = message.phase.kind === "streaming";
    if (streaming && message.text === "" && message.reasoning === "") continue;
    turns.push({
      role: "assistant",
      text: message.text,
      reasoning: message.reasoning,
      model: message.model,
      startedMs: message.startedMs,
      thoughtMs: message.thoughtMs,
      phase: streaming ? { kind: "stopped" } : message.phase,
    });
  }
  return turns;
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parsePhase(value: unknown): ReplyPhase {
  if (!isRecord(value)) return { kind: "stopped" };
  if (value.kind === "error") {
    return {
      kind: "error",
      message:
        typeof value.message === "string" ? value.message : "The reply failed.",
    };
  }
  if (value.kind === "done" && isRecord(value.stats)) {
    const stats = value.stats;
    return {
      kind: "done",
      stats: {
        promptTokens: finite(stats.promptTokens) ?? 0,
        generatedTokens: finite(stats.generatedTokens) ?? 0,
        tokensPerSecond: finite(stats.tokensPerSecond) ?? 0,
        durationMs: finite(stats.durationMs) ?? 0,
      },
    };
  }
  // Streaming, stopped or anything unknown: the reply ended early.
  return { kind: "stopped" };
}

/**
 * Reads saved turns back into a conversation. Entries that make no sense are
 * skipped, and a message with no reply gets a stopped one so it can be retried.
 */
export function parseTurns(
  turns: readonly unknown[],
  fallbackModel: string | null,
): Conversation {
  const messages: PlaygroundMessage[] = [];
  let id = 1;
  for (const turn of turns) {
    if (!isRecord(turn) || typeof turn.text !== "string") continue;
    if (turn.role === "user") {
      messages.push({ id: id++, role: "user", text: turn.text });
    } else if (turn.role === "assistant") {
      messages.push({
        id: id++,
        role: "assistant",
        text: turn.text,
        reasoning: typeof turn.reasoning === "string" ? turn.reasoning : "",
        model:
          typeof turn.model === "string"
            ? turn.model
            : (fallbackModel ?? "Model"),
        startedMs: finite(turn.startedMs) ?? 0,
        thoughtMs: finite(turn.thoughtMs),
        phase: parsePhase(turn.phase),
      });
    }
  }
  if (messages.at(-1)?.role === "user") {
    messages.push({
      id: id++,
      role: "assistant",
      text: "",
      reasoning: "",
      model: fallbackModel ?? "Model",
      startedMs: 0,
      thoughtMs: null,
      phase: { kind: "stopped" },
    });
  }
  return { messages, nextId: id };
}

export function toLoadedChat(chat: Chat): LoadedChat {
  return {
    id: chat.id,
    title: chat.title,
    model: chat.model,
    createdAt: chat.createdAt,
    conversation: parseTurns(chat.turns, chat.model),
  };
}

export type ChatGroupLabel =
  "Today" | "Yesterday" | "Previous 7 days" | "Older";

export type ChatGroup = { label: ChatGroupLabel; chats: ChatSummary[] };

function dayNumber(ms: number): number {
  const date = new Date(ms);
  return Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000,
  );
}

/** Chats matching the filter, in the order given (newest first). */
export function filterChats(
  chats: readonly ChatSummary[],
  query: string,
): ChatSummary[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return [...chats];
  return chats.filter(
    (chat) =>
      chat.title.toLowerCase().includes(needle) ||
      (chat.model?.toLowerCase().includes(needle) ?? false),
  );
}

/** Newest first, split by local calendar day; empty groups are left out. */
export function groupChats(
  chats: readonly ChatSummary[],
  nowMs: number,
): ChatGroup[] {
  const today = dayNumber(nowMs);
  const groups: ChatGroup[] = [
    { label: "Today", chats: [] },
    { label: "Yesterday", chats: [] },
    { label: "Previous 7 days", chats: [] },
    { label: "Older", chats: [] },
  ];
  for (const chat of chats) {
    const age = today - dayNumber(chat.updatedAt);
    const index = age <= 0 ? 0 : age === 1 ? 1 : age <= 7 ? 2 : 3;
    groups[index]?.chats.push(chat);
  }
  return groups.filter((group) => group.chats.length > 0);
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** "Just now", "12 min ago", "3 h ago", then the weekday, then the date. */
export function formatChatTime(ms: number, nowMs: number): string {
  const elapsed = nowMs - ms;
  const age = dayNumber(nowMs) - dayNumber(ms);
  if (age <= 0) {
    if (elapsed < MINUTE) return "Just now";
    if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)} min ago`;
    return `${Math.floor(elapsed / HOUR)} h ago`;
  }
  const date = new Date(ms);
  if (age === 1) {
    return date.toLocaleTimeString("en", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }
  if (age <= 7) return date.toLocaleDateString("en", { weekday: "short" });
  const sameYear = date.getFullYear() === new Date(nowMs).getFullYear();
  return date.toLocaleDateString("en", {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}
