import { Trash2Icon } from "lucide-react";
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  use,
  useMemo,
} from "react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { modelTitle } from "@/domain/models";
import { type Conversation, isStreaming } from "@/domain/playground";
import { servedModelId } from "@/domain/server";
import { useModelScan } from "@/queries/models";
import { type PlaygroundTarget, usePlayground } from "@/state/playground";
import { useServer } from "@/state/server";

export type PickerModel = { id: string; label: string; loaded: boolean };

type PlaygroundContextValue = {
  conversation: Conversation;
  streaming: boolean;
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
  clear: () => void;
};

const PlaygroundContext = createContext<PlaygroundContextValue | null>(null);

export function usePlaygroundContext(): PlaygroundContextValue {
  const context = use(PlaygroundContext);
  if (!context) {
    throw new Error("Playground parts must be inside <Playground>.");
  }
  return context;
}

const DEFAULT_NOTE = "Uses this model's launch settings. Nothing is saved.";

/**
 * A test bench for the running server: one conversation held in memory. The
 * root works out who can answer; the caller arranges the parts.
 */
export function Playground({ children }: { children: ReactNode }) {
  const conversation = usePlayground((s) => s.conversation);
  const pickedId = usePlayground((s) => s.modelId);
  const draft = usePlayground((s) => s.draft);
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const scan = useModelScan();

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

  const note =
    !router && pickedId !== null && servedId !== null && pickedId !== servedId
      ? `Only ${servedName ?? "the served model"} is served right now. Serve all models to pick another.`
      : DEFAULT_NOTE;

  const value = useMemo<PlaygroundContextValue>(() => {
    const store = usePlayground.getState();
    return {
      conversation,
      streaming: isStreaming(conversation),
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
      clear: store.clear,
    };
  }, [conversation, ready, models, router, selectedId, note, target, draft]);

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

/** The title, with whatever controls the caller puts beside it. */
export function PlaygroundHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="flex shrink-0 items-center gap-3 border-b px-7 py-3.5">
      <h1 className="font-extrabold text-[21px] tracking-tight">Playground</h1>
      {children}
    </header>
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

export function PlaygroundNote() {
  const { note } = usePlaygroundContext();
  return (
    <p className="min-w-0 flex-1 truncate text-muted-foreground text-xs">
      {note}
    </p>
  );
}

export function PlaygroundClear() {
  const { conversation, clear } = usePlaygroundContext();
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={clear}
      disabled={conversation.messages.length === 0}
    >
      <Trash2Icon />
      Clear
    </Button>
  );
}
