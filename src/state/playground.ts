import { create } from "zustand";
import { toAppError } from "@/domain/app-error";
import {
  type LoadedChat,
  lastModel,
  newChatId,
  serializeTurns,
  titleFromConversation,
} from "@/domain/chats";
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
import { saveChat } from "@/lib/tauri/chats";
import { playgroundCancel, playgroundSend } from "@/lib/tauri/playground";

/** Who answers: the name apps send (null for one model) and a label to show. */
export type PlaygroundTarget = { model: string | null; label: string };

/** The saved chat on screen; null for a new chat that has not been sent yet. */
export type OpenChat = { id: string; title: string; createdAt: number };

type PlaygroundState = {
  conversation: Conversation;
  chat: OpenChat | null;
  /** Why the last save failed; the conversation carries on regardless. */
  saveError: string | null;
  /** Counts finished saves, so the list of chats knows to refresh. */
  saveTick: number;
  /** Counts new chats, so the message box can take focus. */
  composerTick: number;
  /** The model picked in the Playground, by Dockyard's model id. */
  modelId: string | null;
  draft: string;
  setDraft: (draft: string) => void;
  selectModel: (id: string) => void;
  send: (text: string, target: PlaygroundTarget) => void;
  retry: (target: PlaygroundTarget) => void;
  stop: () => void;
  /** Saves what is on screen now, if it changed since the last save. */
  persist: () => void;
  /** Resolves when every save started so far has finished. */
  whenSaved: () => Promise<void>;
  newChat: () => void;
  openChat: (chat: LoadedChat) => void;
  setTitle: (id: string, title: string) => void;
  /** A chat was deleted: leave it if it is the one on screen. */
  forget: (ids: readonly string[] | "all") => void;
};

/** Events from a request that was stopped or replaced must not touch the next one. */
let run = 0;
let activeRequest: number | null = null;
/** Saves run one after another, so an old one never lands after a new one. */
let queue: Promise<void> = Promise.resolve();
/** Chats deleted while a save for them may still be queued. */
const deleted = new Set<string>();
/** The conversation last written for the open chat, to skip identical saves. */
let savedConversation: Conversation | null = null;

export const usePlayground = create<PlaygroundState>()((set, get) => {
  const start = (target: PlaygroundTarget) => {
    const mine = ++run;
    activeRequest = null;
    const onEvent = (event: PlaygroundEvent) => {
      if (mine !== run) return;
      set((s) => ({
        conversation: applyEvent(s.conversation, event, Date.now()),
      }));
      // Never per streamed delta: only when the exchange ends.
      if (event.kind === "done" || event.kind === "error") get().persist();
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

  /** Ends a reply in progress and saves what arrived. */
  const settle = () => {
    if (isStreaming(get().conversation)) {
      halt();
      set((s) => ({ conversation: stopReply(s.conversation, Date.now()) }));
    }
    get().persist();
  };

  const leave = (next: Partial<PlaygroundState>) => {
    halt();
    savedConversation = next.conversation ?? null;
    set({ saveError: null, ...next });
  };

  return {
    conversation: EMPTY_CONVERSATION,
    chat: null,
    saveError: null,
    saveTick: 0,
    composerTick: 0,
    modelId: null,
    draft: "",
    setDraft: (draft) => set({ draft }),
    selectModel: (modelId) => set({ modelId }),
    send: (text, target) => {
      const trimmed = text.trim();
      if (trimmed === "" || isStreaming(get().conversation)) return;
      const created = get().chat === null;
      set((s) => ({
        draft: "",
        conversation: appendTurn(
          s.conversation,
          trimmed,
          target.label,
          Date.now(),
        ),
      }));
      // A new chat appears in the list at once, not when the reply ends.
      if (created) get().persist();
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
      settle();
    },
    persist: () => {
      const { conversation, chat } = get();
      if (conversation.messages.length === 0) return;
      if (chat && conversation === savedConversation) return;
      const open: OpenChat = chat ?? {
        id: newChatId(),
        title: titleFromConversation(conversation),
        createdAt: Date.now(),
      };
      if (!chat) set({ chat: open });
      const turns = serializeTurns(conversation);
      const model = lastModel(conversation);
      queue = queue
        .then(async () => {
          if (deleted.has(open.id)) return;
          // A rename since this save was asked for must not be undone.
          const current = get().chat;
          const title = current?.id === open.id ? current.title : open.title;
          await saveChat({
            id: open.id,
            title,
            model,
            createdAt: open.createdAt,
            updatedAt: Date.now(),
            turns,
          });
          if (get().chat?.id === open.id) savedConversation = conversation;
          set((s) => ({ saveError: null, saveTick: s.saveTick + 1 }));
        })
        .catch((error) => {
          set({ saveError: toAppError(error).message });
        });
    },
    whenSaved: () => queue,
    newChat: () => {
      settle();
      leave({ conversation: EMPTY_CONVERSATION, chat: null });
      set((s) => ({ composerTick: s.composerTick + 1 }));
    },
    openChat: (loaded) => {
      if (get().chat?.id === loaded.id) return;
      settle();
      leave({
        conversation: loaded.conversation,
        chat: {
          id: loaded.id,
          title: loaded.title,
          createdAt: loaded.createdAt,
        },
      });
    },
    setTitle: (id, title) =>
      set((s) => (s.chat?.id === id ? { chat: { ...s.chat, title } } : s)),
    forget: (ids) => {
      const open = get().chat;
      if (!open) return;
      if (ids === "all" || ids.includes(open.id)) {
        deleted.add(open.id);
        leave({ conversation: EMPTY_CONVERSATION, chat: null });
      }
    },
  };
});
