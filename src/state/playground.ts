import { create } from "zustand";
import { toAppError } from "@/domain/app-error";
import {
  appendTurn,
  applyEvent,
  type Conversation,
  EMPTY_CONVERSATION,
  isStreaming,
  lastUserText,
  type PlaygroundEvent,
  requestMessages,
  retryLast,
  stopReply,
} from "@/domain/playground";
import { playgroundCancel, playgroundSend } from "@/lib/tauri/playground";

/** Who answers: the name apps send (null for one model) and a label to show. */
export type PlaygroundTarget = { model: string | null; label: string };

type PlaygroundState = {
  /** In memory only: it clears when Dockyard closes. */
  conversation: Conversation;
  /** The model picked in the Playground, by Dockyard's model id. */
  modelId: string | null;
  draft: string;
  setDraft: (draft: string) => void;
  selectModel: (id: string) => void;
  send: (text: string, target: PlaygroundTarget) => void;
  retry: (target: PlaygroundTarget) => void;
  stop: () => void;
  clear: () => void;
};

/** Events from a request that was stopped or cleared must not touch the next one. */
let run = 0;
let activeRequest: number | null = null;

export const usePlayground = create<PlaygroundState>()((set, get) => {
  const start = (target: PlaygroundTarget) => {
    const mine = ++run;
    activeRequest = null;
    const onEvent = (event: PlaygroundEvent) => {
      if (mine !== run) return;
      set((s) => ({
        conversation: applyEvent(s.conversation, event, Date.now()),
      }));
    };
    playgroundSend(
      {
        model: target.model,
        messages: requestMessages(get().conversation),
        temperature: null,
      },
      onEvent,
    ).then(
      (id) => {
        if (mine === run) activeRequest = id;
        // Stopped before the id came back: cancel it now.
        else void playgroundCancel(id).catch(() => {});
      },
      (error) => onEvent({ kind: "error", message: toAppError(error).message }),
    );
  };

  const halt = () => {
    run += 1;
    const id = activeRequest;
    activeRequest = null;
    if (id !== null) void playgroundCancel(id).catch(() => {});
  };

  return {
    conversation: EMPTY_CONVERSATION,
    modelId: null,
    draft: "",
    setDraft: (draft) => set({ draft }),
    selectModel: (modelId) => set({ modelId }),
    send: (text, target) => {
      const trimmed = text.trim();
      if (trimmed === "" || isStreaming(get().conversation)) return;
      set((s) => ({
        draft: "",
        conversation: appendTurn(
          s.conversation,
          trimmed,
          target.label,
          Date.now(),
        ),
      }));
      start(target);
    },
    retry: (target) => {
      const { conversation } = get();
      if (isStreaming(conversation) || lastUserText(conversation) === null) {
        return;
      }
      set({ conversation: retryLast(conversation, target.label, Date.now()) });
      start(target);
    },
    stop: () => {
      if (!isStreaming(get().conversation)) return;
      halt();
      set((s) => ({ conversation: stopReply(s.conversation, Date.now()) }));
    },
    clear: () => {
      halt();
      set({ conversation: EMPTY_CONVERSATION });
    },
  };
});
