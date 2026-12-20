import { titleFromMessage } from "@/domain/chats";
import type { Conversation } from "@/domain/playground";
import { useLayout } from "@/state/layout";
import { usePlayground } from "@/state/playground";
import { DEMO_CHAT_ID } from "../chats";
import { QWEN14 } from "../models";
import type { Scene } from "./util";

const PROMPT =
  "Write a Python function that merges overlapping intervals, and say what it costs.";

const ANSWER = [
  "Sort the intervals by start, then walk through them once. If the next interval starts before the current one ends, extend the current one. Otherwise, start a new one.",
  "```python\ndef merge_intervals(intervals):\n    merged = []\n    for start, end in sorted(intervals):\n        if merged and start <= merged[-1][1]:\n            merged[-1][1] = max(merged[-1][1], end)\n        else:\n            merged.append([start, end])\n    return merged\n```",
  "It runs in O(n log n) because of the sort, and uses O(n) extra space for the result. Intervals that only touch, like [1, 3] and [3, 5], are merged too; use < instead of <= if they should stay apart.",
].join("\n");

/** A finished answer from Qwen3 14B, with its speed underneath. */
export const playground: Scene = {
  run: () => {
    const now = Date.now();
    const conversation: Conversation = {
      nextId: 3,
      messages: [
        {
          id: 1,
          role: "user",
          text: PROMPT,
        },
        {
          id: 2,
          role: "assistant",
          model: "Qwen3 14B",
          reasoning:
            "The person wants merging of overlapping intervals. Sort by start, sweep once, compare with the last merged end.",
          text: ANSWER,
          startedMs: now - 9_000,
          thoughtMs: 2_400,
          phase: {
            kind: "done",
            stats: {
              promptTokens: 38,
              generatedTokens: 241,
              tokensPerSecond: 49.6,
              durationMs: 5_100,
            },
          },
        },
      ],
    };
    usePlayground.setState({
      conversation,
      modelId: QWEN14,
      chat: {
        id: DEMO_CHAT_ID,
        title: titleFromMessage(PROMPT),
        createdAt: now - 10 * 60_000,
      },
    });
    useLayout.getState().showSection("playground");
  },
};
