import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  use,
  useMemo,
} from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { lastModel, NEW_CHAT_TITLE } from "@/domain/chats";
import { modelTitle } from "@/domain/models";
import { type Conversation, isStreaming } from "@/domain/playground";
import { servedModelId } from "@/domain/server";
import { useChatListSync } from "@/queries/chats";
import { useModelScan } from "@/queries/models";
import { type PlaygroundTarget, usePlayground } from "@/state/playground";
import { useServer } from "@/state/server";

export type PickerModel = { id: string; label: string; loaded: boolean };

type PlaygroundContextValue = {
  conversation: Conversation;
  streaming: boolean;
  /** The title of the chat on screen, or "New chat" before it is sent. */
  title: string;
  /** A chat has something to read, whether or not the server runs. */
  hasMessages: boolean;
  /** Why the last save failed, if it did. */
  saveError: string | null;
  retrySave: () => void;
  /** The server is up and can answer. */
  ready: boolean;
  models: PickerModel[];
  /** One model is served, so there is nothing to choose. */
  locked: boolean;
  selectedId: string | null;
  /** Why the picked model may not be the one that answers, if so. */
  note: string;
  /** Who answers the next message; null until the server is running. */
  target: PlaygroundTarget | null;
  draft: string;
  setDraft: (draft: string) => void;
  selectModel: (id: string) => void;
  send: () => void;
  retry: () => void;
  stop: () => void;
};

const PlaygroundContext = createContext<PlaygroundContextValue | null>(null);

export function usePlaygroundContext(): PlaygroundContextValue {
  const context = use(PlaygroundContext);
  if (!context) {
    throw new Error("Playground parts must be inside <Playground>.");
  }
  return context;
}

const DEFAULT_NOTE =
  "Uses this model's launch settings. Chats are saved on this computer.";

/**
 * A test bench for the server: one chat on screen, saved as it goes and
 * readable while the server is stopped. The root works out who can answer; the
 * caller arranges the parts.
 */
export function Playground({ children }: { children: ReactNode }) {
  const conversation = usePlayground((s) => s.conversation);
  const pickedId = usePlayground((s) => s.modelId);
  const draft = usePlayground((s) => s.draft);
  const chat = usePlayground((s) => s.chat);
  const saveError = usePlayground((s) => s.saveError);
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const scan = useModelScan();
  useChatListSync();

  const ready = status.state === "running";
  const router = status.state !== "stopped" && status.model.mode === "router";
  const servedId = servedModelId(status);
  const servedName =
    status.state !== "stopped" && status.model.mode === "single"
      ? status.model.name
      : null;

  const models = useMemo<PickerModel[]>(() => {
    if (!router) {
      return servedId && servedName
        ? [{ id: servedId, label: servedName, loaded: true }]
        : [];
    }
    const loaded = new Set(
      routerModels.filter((m) => m.state === "loaded").map((m) => m.id),
    );
    return (scan.data?.models ?? [])
      .filter((model) => model.complete)
      .map((model) => ({
        id: model.id,
        label: modelTitle(model),
        loaded: loaded.has(model.id),
      }));
  }, [router, servedId, servedName, routerModels, scan.data]);

  // Derived, so a model deleted or unloaded meanwhile never leaves a stale pick.
  const selectedId = router
    ? ((
        models.find((m) => m.id === pickedId) ??
        models.find((m) => m.loaded) ??
        models[0]
      )?.id ?? null)
    : servedId;
  const selected = models.find((m) => m.id === selectedId) ?? null;

  const target = useMemo<PlaygroundTarget | null>(() => {
    if (!ready || !selected) return null;
    if (!router) return { model: null, label: selected.label };
    const alias = routerModels.find((m) => m.id === selected.id)?.alias;
    return { model: alias ?? selected.id, label: selected.label };
  }, [ready, router, selected, routerModels]);

  const earlier = lastModel(conversation);
  const note =
    !router && pickedId !== null && servedId !== null && pickedId !== servedId
      ? `Only ${servedName ?? "the served model"} is served right now. Serve all models to pick another.`
      : target && earlier !== null && earlier !== target.label
        ? `Earlier replies came from ${earlier}. New ones come from ${target.label}.`
        : DEFAULT_NOTE;

  const value = useMemo<PlaygroundContextValue>(() => {
    const store = usePlayground.getState();
    return {
      conversation,
      streaming: isStreaming(conversation),
      title: chat?.title ?? NEW_CHAT_TITLE,
      hasMessages: conversation.messages.length > 0,
      saveError,
      retrySave: () => usePlayground.getState().persist(),
      ready,
      models,
      locked: !router,
      selectedId,
      note,
      target,
      draft,
      setDraft: store.setDraft,
      selectModel: store.selectModel,
      send: () => {
        if (target) usePlayground.getState().send(draft, target);
      },
      retry: () => {
        if (target) usePlayground.getState().retry(target);
      },
      stop: store.stop,
    };
  }, [
    conversation,
    chat,
    saveError,
    ready,
    models,
    router,
    selectedId,
    note,
    target,
    draft,
  ]);

  // Esc stops a reply from anywhere in the Playground, unless a menu used it.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && value.streaming && !event.defaultPrevented) {
      event.preventDefault();
      value.stop();
    }
  };

  return (
    <PlaygroundContext value={value}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: forwards Esc from the controls inside it */}
      <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
        {children}
      </div>
    </PlaygroundContext>
  );
}

/** The bar above the chat, with whatever the caller puts in it. */
export function PlaygroundHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="flex shrink-0 items-center gap-3 border-b px-6 py-3">
      {children}
    </header>
  );
}

/** The chat's title with the note about who answers beneath it. */
export function PlaygroundTitle() {
  const { title, note } = usePlaygroundContext();
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <h2 className="truncate font-semibold text-[15px]">{title}</h2>
      <p className="truncate text-muted-foreground text-xs">{note}</p>
    </div>
  );
}

/** Shows its children only while the server can answer. */
export function PlaygroundOnline({ children }: { children: ReactNode }) {
  return usePlaygroundContext().ready ? children : null;
}

/** Shows its children only while the server cannot answer. */
export function PlaygroundOffline({ children }: { children: ReactNode }) {
  return usePlaygroundContext().ready ? null : children;
}

export function PlaygroundModelSelect() {
  const { models, selectedId, selectModel, locked, streaming } =
    usePlaygroundContext();
  const items = models.map((m) => ({ value: m.id, label: m.label }));
  return (
    <Select
      value={selectedId}
      items={items}
      disabled={locked || streaming || models.length === 0}
      onValueChange={(value) => {
        if (typeof value === "string") selectModel(value);
      }}
    >
      <SelectTrigger size="sm" aria-label="Model" className="max-w-80">
        <SelectValue placeholder="No models installed" />
      </SelectTrigger>
      <SelectContent>
        {models.map((m) => (
          <SelectItem key={m.id} value={m.id}>
            <span className="truncate">{m.label}</span>
            {m.loaded ? (
              <span className="ml-auto pl-3 text-muted-foreground text-xs">
                Loaded
              </span>
            ) : null}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
