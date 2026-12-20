import type { Chat, ChatSummary } from "@/domain/chats";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const DEMO_CHAT_ID = "demo-merge-intervals";

type Spec = {
  id: string;
  title: string;
  model: string;
  /** How long ago it was last used. */
  ago: number;
  user: string;
  reply: string;
};

const QWEN = "Qwen3 14B";
const LLAMA = "Llama 3.2 3B Instruct";
const GEMMA = "Gemma 3 12B";

const SPECS: Spec[] = [
  {
    id: DEMO_CHAT_ID,
    title:
      "Write a Python function that merges overlapping intervals, and say what it costs.",
    model: QWEN,
    ago: 4 * MIN,
    user: "Write a Python function that merges overlapping intervals, and say what it costs.",
    reply: "Sort by start, then sweep once.",
  },
  {
    id: "demo-commit",
    title: "Summarise this diff as a commit message",
    model: LLAMA,
    ago: 3 * HOUR,
    user: "Summarise this diff as a commit message.",
    reply: "Add a chat history to the Playground.",
  },
  {
    id: "demo-regex",
    title: "A regex for ISO 8601 dates with optional time",
    model: QWEN,
    ago: 7 * HOUR,
    user: "A regex for ISO 8601 dates with optional time.",
    reply: "^\\d{4}-\\d{2}-\\d{2}(T\\d{2}:\\d{2}(:\\d{2})?)?$",
  },
  {
    id: "demo-sql",
    title: "Explain the difference between LEFT JOIN and INNER JOIN",
    model: GEMMA,
    ago: DAY + 2 * HOUR,
    user: "Explain the difference between LEFT JOIN and INNER JOIN.",
    reply: "INNER JOIN keeps only matching rows.",
  },
  {
    id: "demo-email",
    title: "Draft a polite reply declining a meeting",
    model: LLAMA,
    ago: 3 * DAY,
    user: "Draft a polite reply declining a meeting.",
    reply: "Thank you for the invitation.",
  },
  {
    id: "demo-rust",
    title: "Why does the borrow checker reject this closure?",
    model: QWEN,
    ago: 5 * DAY,
    user: "Why does the borrow checker reject this closure?",
    reply: "The closure borrows `v` mutably while it is also read.",
  },
  {
    id: "demo-names",
    title: "Ten names for a quiet desktop utility",
    model: GEMMA,
    ago: 12 * DAY,
    user: "Ten names for a quiet desktop utility.",
    reply: "Harbor, Quay, Mooring, Slip, Berth.",
  },
  {
    id: "demo-bash",
    title: "One-liner to find the 10 largest files in a folder",
    model: LLAMA,
    ago: 31 * DAY,
    user: "One-liner to find the 10 largest files in a folder.",
    reply: "du -ah . | sort -rh | head -n 10",
  },
];

export function demoChats(now: number): {
  summaries: ChatSummary[];
  chats: Map<string, Chat>;
} {
  const chats = new Map<string, Chat>();
  const summaries: ChatSummary[] = [];
  for (const spec of SPECS) {
    const updatedAt = now - spec.ago;
    const chat: Chat = {
      id: spec.id,
      title:
        spec.title.length > 60 ? `${spec.title.slice(0, 59)}…` : spec.title,
      model: spec.model,
      createdAt: updatedAt - 6 * MIN,
      updatedAt,
      turns: [
        { role: "user", text: spec.user },
        {
          role: "assistant",
          text: spec.reply,
          reasoning: "",
          model: spec.model,
          startedMs: updatedAt - 20_000,
          thoughtMs: null,
          phase: {
            kind: "done",
            stats: {
              promptTokens: 24,
              generatedTokens: 62,
              tokensPerSecond: 47.2,
              durationMs: 1_300,
            },
          },
        },
      ],
    };
    chats.set(chat.id, chat);
    summaries.push({
      id: chat.id,
      title: chat.title,
      model: chat.model,
      createdAt: chat.createdAt,
      updatedAt,
      turnCount: 2,
    });
  }
  return { summaries, chats };
}
