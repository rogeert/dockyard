import {
  AlertTriangleIcon,
  CheckIcon,
  FlaskConicalIcon,
  FolderOpenIcon,
  MemoryStickIcon,
  PackageIcon,
  PlayIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useRef,
  useState,
} from "react";
import { CopyButton } from "@/components/copy-button";
import { FitYard, HullChip } from "@/components/hold";
import { useServeMode, useServerControl } from "@/components/server-controls";
import {
  SplitViewCentered,
  SplitViewDetail,
  SplitViewList,
  SplitViewListBody,
  SplitViewListHeader,
} from "@/components/split-view";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { UnavailableAction } from "@/components/unavailable-action";
import { formatBytes } from "@/domain/bytes";
import { memoryNeeded } from "@/domain/discover";
import {
  isHeld,
  isProblem,
  type ModelStatus,
  modelNote,
  modelStatus,
} from "@/domain/model-status";
import { updateFor } from "@/domain/model-updates";
import {
  apiName,
  arrangeModels,
  formatAge,
  formatContext,
  formatLastUsed,
  isModelSort,
  type LocalModel,
  type ModelSort,
  modelQuant,
  modelTitle,
  type PartialFile,
  type ScanResult,
  SORT_LABELS,
  SORTS,
  totalSize,
} from "@/domain/models";
import { isBusy, isRouter, servedModelId } from "@/domain/server";
import { isMac } from "@/lib/platform";
import { useResumePartial } from "@/queries/downloads";
import { useHullColours } from "@/queries/hold";
import { useModelUpdates } from "@/queries/model-updates";
import {
  useDeleteModel,
  useDeletePartial,
  useOpenModelsFolder,
  useRevealModel,
} from "@/queries/models";
import { useModelAction } from "@/queries/server";
import { useLayout } from "@/state/layout";
import { usePc } from "@/state/pc";
import { usePlayground } from "@/state/playground";
import { useServer } from "@/state/server";
import { ModelCleanup, ModelCleanupTrigger } from "./model-cleanup";
import { ModelLaunchSettings } from "./model-launch-settings";
import { ModelUpdateBanner } from "./model-update-banner";
import { ModelUpdateCheck } from "./model-update-check";

const FILTERS = ["all", "loaded"] as const;
type ModelFilter = (typeof FILTERS)[number];
const FILTER_LABELS: Record<ModelFilter, string> = {
  all: "All",
  loaded: "Loaded",
};

const FIND_KEYS = isMac ? "⌘F" : "Ctrl F";

type DeleteTarget =
  | { kind: "model"; model: LocalModel }
  | { kind: "partial"; partial: PartialFile };

type ModelLibraryContextValue = {
  scan: ScanResult;
  visible: LocalModel[];
  selected: LocalModel | null;
  select: (id: string) => void;
  query: string;
  setQuery: (query: string) => void;
  sort: ModelSort;
  setSort: (sort: ModelSort) => void;
  filter: ModelFilter;
  setFilter: (filter: ModelFilter) => void;
  statusOf: (model: LocalModel) => ModelStatus;
  pending: DeleteTarget | null;
  askDelete: (target: DeleteTarget) => void;
  closeDelete: () => void;
  notice: string | null;
  setNotice: (notice: string | null) => void;
  /** Where focus goes after a dialog closes, since its trigger may be gone. */
  listRef: RefObject<HTMLDivElement | null>;
};

const ModelLibraryContext = createContext<ModelLibraryContextValue | null>(
  null,
);

function useModelLibrary(): ModelLibraryContextValue {
  const context = use(ModelLibraryContext);
  if (!context) {
    throw new Error("ModelLibrary parts must be inside <ModelLibrary>.");
  }
  return context;
}

/** Owns selection, filtering, sorting and the pending delete for one scan. */
export function ModelLibrary({
  scan,
  children,
}: {
  scan: ScanResult;
  children: ReactNode;
}) {
  const layoutModelId = useLayout((s) => s.modelId);
  const serverStatus = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const [selectedId, setSelectedId] = useState<string | null>(layoutModelId);
  const [seenLayoutId, setSeenLayoutId] = useState(layoutModelId);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<ModelSort>("name");
  const [filter, setFilter] = useState<ModelFilter>("all");
  const [pending, setPending] = useState<DeleteTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Another screen asked to open a model here (showModel).
  if (layoutModelId !== seenLayoutId) {
    setSeenLayoutId(layoutModelId);
    if (layoutModelId) {
      setSelectedId(layoutModelId);
      setFilter("all");
      setQuery("");
    }
  }

  const statusOf = (model: LocalModel) =>
    modelStatus(model, serverStatus, routerModels);
  const arranged = arrangeModels(scan.models, query, sort);
  const visible =
    filter === "loaded"
      ? arranged.filter((model) => isHeld(statusOf(model)))
      : arranged;
  // Keep the picked model while it is listed; otherwise show the first one.
  const selected =
    visible.find((model) => model.id === selectedId) ?? visible[0] ?? null;

  return (
    <ModelLibraryContext
      value={{
        scan,
        visible,
        selected,
        select: setSelectedId,
        query,
        setQuery,
        sort,
        setSort,
        filter,
        setFilter,
        statusOf,
        pending,
        askDelete: setPending,
        closeDelete: () => setPending(null),
        notice,
        setNotice,
        listRef,
      }}
    >
      {children}
    </ModelLibraryContext>
  );
}

export function ModelLibraryList({ children }: { children?: ReactNode }) {
  const {
    scan,
    visible,
    selected,
    select,
    query,
    setQuery,
    sort,
    setSort,
    filter,
    setFilter,
    statusOf,
    askDelete,
    notice,
    setNotice,
    listRef: list,
  } = useModelLibrary();
  const open = useOpenModelsFolder();
  const updates = useModelUpdates();
  const colours = useHullColours();
  const search = useRef<HTMLInputElement>(null);
  const count = scan.models.length;
  const now = Date.now();

  // Ctrl or Cmd F jumps to the filter while this list is on screen.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const mod = isMac ? event.metaKey : event.ctrlKey;
      if (mod && !event.shiftKey && !event.altKey && event.key === "f") {
        event.preventDefault();
        search.current?.focus();
        search.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const move = (index: number) => {
    const next = visible[Math.max(0, Math.min(visible.length - 1, index))];
    if (!next) return;
    select(next.id);
    list.current
      ?.querySelector<HTMLElement>(`[data-model-id="${CSS.escape(next.id)}"]`)
      ?.focus();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const at = selected ? visible.indexOf(selected) : -1;
    if (event.key === "ArrowDown") move(at + 1);
    else if (event.key === "ArrowUp") move(at - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(visible.length - 1);
    else if (
      selected &&
      (event.key === "Delete" || (isMac && event.key === "Backspace"))
    ) {
      askDelete({ kind: "model", model: selected });
    } else return;
    event.preventDefault();
  };

  return (
    <SplitViewList label="Models">
      <SplitViewListHeader
        title="Models"
        count={count}
        action={<ModelUpdateCheck onResult={setNotice} />}
      >
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={search}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter models"
            aria-label="Filter models"
            aria-keyshortcuts={isMac ? "Meta+F" : "Control+F"}
            className="pr-14 pl-8"
          />
          <kbd className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 font-mono text-xs text-muted-foreground">
            {FIND_KEYS}
          </kbd>
        </div>
        <div className="flex items-center gap-2">
          <ToggleGroup
            aria-label="Show"
            variant="outline"
            spacing={0}
            value={[filter]}
            onValueChange={(values) => {
              const next = FILTERS.find((value) => value === values[0]);
              if (next) setFilter(next);
            }}
          >
            {FILTERS.map((value) => (
              <ToggleGroupItem key={value} value={value}>
                {FILTER_LABELS[value]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <span className="flex-1" />
          <Select
            value={sort}
            items={SORT_LABELS}
            onValueChange={(value) => {
              if (isModelSort(value)) setSort(value);
            }}
          >
            <SelectTrigger size="sm" aria-label="Sort">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORTS.map((value) => (
                <SelectItem key={value} value={value}>
                  {SORT_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p
          aria-live="polite"
          className="text-secondary-foreground text-xs empty:hidden"
        >
          {notice}
        </p>
      </SplitViewListHeader>
      <SplitViewListBody>
        {visible.length === 0 && count > 0 ? (
          <p className="px-2 py-3 text-muted-foreground">
            {query
              ? `No models match “${query}”`
              : "No model is loaded. Start the server and load one to see it here"}
          </p>
        ) : null}
        <div
          ref={list}
          role="listbox"
          aria-label="Models"
          tabIndex={-1}
          onKeyDown={onKeyDown}
          className="flex flex-col gap-0.5"
        >
          {visible.map((model) => {
            const isSelected = model.id === selected?.id;
            const state = statusOf(model);
            const quant = modelQuant(model);
            return (
              <button
                key={model.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                data-model-id={model.id}
                onClick={() => select(model.id)}
                className="flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left outline-none transition-colors [contain-intrinsic-size:auto_54px] [content-visibility:auto] hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-selected:bg-accent"
              >
                <HullChip
                  colour={colours.get(model.id) ?? 1}
                  filled={state.kind === "loaded"}
                  className="mt-1"
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">
                    {modelTitle(model)}
                  </span>
                  <span className="truncate text-muted-foreground text-xs">
                    {quant ? `${quant}, ` : ""}
                    <span className={isProblem(state) ? "text-warning" : ""}>
                      {[
                        modelNote(model, state, now),
                        updateFor(updates.data, model.id)
                          ? "update available"
                          : null,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </span>
                  </span>
                </span>
                <span className="self-center text-[13px] text-muted-foreground tabular-nums">
                  {formatBytes(model.size)}
                </span>
              </button>
            );
          })}
        </div>
        {children}
      </SplitViewListBody>
      <div className="flex items-center gap-2 border-t narrow:flex-wrap p-4 text-muted-foreground text-xs">
        <span
          className="flex min-w-0 flex-1 flex-col narrow:basis-full"
          title={`${formatBytes(totalSize(scan.models))} in ${scan.root}`}
        >
          <span className="tabular-nums">
            {formatBytes(totalSize(scan.models))} in
          </span>
          <span className="truncate">{scan.root}</span>
        </span>
        {count > 0 ? <ModelCleanupTrigger /> : null}
        <Button variant="outline" size="sm" onClick={() => open.mutate()}>
          Open folder
        </Button>
      </div>
    </SplitViewList>
  );
}

/** Partial downloads left in the folder, each with a way to discard it. */
export function ModelLibraryPartials() {
  const { scan, askDelete } = useModelLibrary();
  const resume = useResumePartial();
  if (scan.partials.length === 0) return null;
  return (
    <section aria-label="Incomplete downloads" className="mt-2 flex flex-col">
      <h2 className="px-2 py-2 font-medium text-muted-foreground text-xs">
        Incomplete downloads
      </h2>
      {resume.error ? (
        <p role="alert" className="px-2 pb-2 text-destructive text-xs">
          {resume.error.message}
        </p>
      ) : null}
      {scan.partials.map((partial) => (
        <div key={partial.path} className="flex items-center gap-2 px-2 py-1">
          <span className="min-w-0 flex-1 truncate font-mono text-xs">
            {partial.path}
          </span>
          <span className="text-muted-foreground text-xs tabular-nums">
            {formatBytes(partial.size)}
          </span>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => resume.mutate(partial.path)}
            disabled={resume.isPending}
          >
            Resume
          </Button>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => askDelete({ kind: "partial", partial })}
          >
            Discard
          </Button>
        </div>
      ))}
    </section>
  );
}

export function ModelLibraryDetail() {
  const { scan, selected, askDelete, statusOf } = useModelLibrary();
  const reveal = useRevealModel();
  const isRouterMode = useServeMode() === "router";
  const showSection = useLayout((s) => s.showSection);

  if (!selected) {
    return (
      <SplitViewCentered
        title="Nothing selected"
        description="Pick a model to see its files and details."
      />
    );
  }

  const model = selected;
  const state = statusOf(model);
  const facts = [
    { label: "Size", value: formatBytes(model.size) },
    { label: "Quantisation", value: modelQuant(model) ?? "Unknown" },
    {
      label: "Context",
      value: model.gguf?.contextLength
        ? formatContext(model.gguf.contextLength)
        : "Unknown",
    },
    { label: "Last used", value: formatLastUsed(model.lastUsed, Date.now()) },
  ];
  const origin = [
    model.folder,
    model.gguf?.architecture,
    model.gguf?.sizeLabel,
    `changed ${formatAge(model.modified, Date.now())}`,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <SplitViewDetail>
      <div className="flex flex-col gap-4 p-6">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
          <div className="flex min-w-0 flex-1 basis-48 flex-col">
            <h2 className="break-words font-semibold text-2xl leading-8">
              {modelTitle(model)}
            </h2>
            <span
              className="truncate text-[13px] text-muted-foreground"
              title={origin}
            >
              {origin}
            </span>
          </div>
          <div className="flex flex-wrap items-start gap-2">
            <Button
              variant="ghost"
              onClick={() => askDelete({ kind: "model", model })}
              aria-keyshortcuts="Delete"
            >
              Delete
              <Kbd>{isMac ? "⌫" : "Del"}</Kbd>
            </Button>
            {model.complete ? (
              <Button
                variant="outline"
                onClick={() => {
                  usePlayground.getState().selectModel(model.id);
                  showSection("playground");
                }}
              >
                <FlaskConicalIcon />
                Try in Playground
              </Button>
            ) : null}
            <ModelPrimaryAction model={model} />
          </div>
        </div>

        {reveal.error ? (
          <p role="alert" className="text-destructive text-sm">
            {reveal.error.message}
          </p>
        ) : null}
        {state.kind === "incomplete" ? (
          <p className="flex items-center gap-2 text-sm text-warning">
            <AlertTriangleIcon className="size-4 shrink-0" />
            {modelNote(model, state, Date.now())}. It cannot be loaded until
            every part is in the folder
          </p>
        ) : null}
        {model.headerError ? (
          <p className="flex items-center gap-2 text-sm text-warning">
            <AlertTriangleIcon className="size-4 shrink-0" />
            {model.headerError}
          </p>
        ) : null}

        <ModelUpdateBanner model={model} />

        <dl className="grid grid-cols-[repeat(auto-fit,minmax(104px,1fr))] gap-4">
          {facts.map((fact) => (
            <div key={fact.label} className="flex min-w-0 flex-col">
              <dt className="text-[13px] text-muted-foreground">
                {fact.label}
              </dt>
              <dd className="truncate font-medium text-base tabular-nums">
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>

        {model.complete ? <ModelMemory model={model} state={state} /> : null}

        <ModelApiName model={model} />

        {model.complete ? (
          <ModelLaunchSettings
            model={model}
            reloadsOnSave={
              isRouterMode && isHeld(state) && state.kind !== "asleep"
            }
          />
        ) : null}

        <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
          <h3 className="font-semibold text-sm">
            {model.files.length === 1 ? "File" : "Files"}
          </h3>
          {model.files.map((file) => (
            <div key={file.path} className="flex items-center gap-3">
              <span
                className="min-w-0 flex-1 truncate font-mono text-xs"
                title={file.path}
              >
                {file.path}
              </span>
              <span className="text-[13px] tabular-nums">
                {formatBytes(file.size)}
              </span>
              <span className="text-muted-foreground text-xs">Not checked</span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => reveal.mutate(model.id)}
                disabled={reveal.isPending}
              >
                <FolderOpenIcon />
                Show in folder
              </Button>
            </div>
          ))}
          <p className="text-muted-foreground text-xs">
            Dockyard checks SHA-256 for the files it downloads. Files added by
            hand have nothing to check against. In{" "}
            <span className="font-mono">{scan.root}</span>.
          </p>
        </section>
      </div>
    </SplitViewDetail>
  );
}

/** Confirms a delete, saying exactly what goes and how much space it frees. */
export function ModelLibraryDeleteDialog() {
  const { pending, closeDelete, setNotice, listRef, statusOf } =
    useModelLibrary();
  const deleteModel = useDeleteModel();
  const deletePartial = useDeletePartial();
  const busy = deleteModel.isPending || deletePartial.isPending;
  const error = deleteModel.error ?? deletePartial.error;

  const name =
    pending?.kind === "model"
      ? modelTitle(pending.model)
      : pending?.kind === "partial"
        ? pending.partial.path
        : "";
  const size =
    pending?.kind === "model"
      ? pending.model.size
      : pending?.kind === "partial"
        ? pending.partial.size
        : 0;
  const fileCount = pending?.kind === "model" ? pending.model.files.length : 1;
  const held = pending?.kind === "model" && isHeld(statusOf(pending.model));

  const confirm = async () => {
    if (!pending) return;
    try {
      const result =
        pending.kind === "model"
          ? await deleteModel.mutateAsync(pending.model)
          : await deletePartial.mutateAsync(pending.partial.path);
      setNotice(`Deleted ${name}. ${formatBytes(result.bytesFreed)} freed.`);
      closeDelete();
    } catch {
      // The error is shown in the dialog from the mutation state.
    }
  };

  return (
    <AlertDialog
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open && !busy) {
          closeDelete();
          deleteModel.reset();
          deletePartial.reset();
        }
      }}
    >
      <AlertDialogContent finalFocus={listRef}>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {pending?.kind === "partial"
              ? "Discard this partial download?"
              : `Delete ${name}?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            This deletes {fileCount} {fileCount === 1 ? "file" : "files"} from
            your models folder and frees {formatBytes(size)}. They are deleted,
            not moved to the trash.
            {held ? " The model is loaded, so it is unloaded first." : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error.message}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={confirm} disabled={busy}>
            {busy ? "Deleting…" : `Delete, free ${formatBytes(size)}`}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** The library when the folder holds no models yet. */
export function ModelLibraryEmpty({ onDiscover }: { onDiscover: () => void }) {
  const { scan } = useModelLibrary();
  const open = useOpenModelsFolder();
  return (
    <SplitViewCentered
      icon={<PackageIcon />}
      title="No models yet"
      description={
        <>
          GGUF files in <span className="font-mono text-xs">{scan.root}</span>{" "}
          show up here, including ones you copy in yourself.
        </>
      }
    >
      <Button onClick={onDiscover}>Discover models</Button>
      <Button variant="outline" onClick={() => open.mutate()}>
        Open folder
      </Button>
    </SplitViewCentered>
  );
}

/**
 * Router mode: loads or unloads the model in the running server. Single mode:
 * starts or switches the server to this model.
 */
function ModelPrimaryAction({ model }: { model: LocalModel }) {
  const mode = useServeMode();
  return mode === "router" ? (
    <ModelLoadAction model={model} />
  ) : (
    <ModelServeAction model={model} />
  );
}

function ModelLoadAction({ model }: { model: LocalModel }) {
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const action = useModelAction();
  const entry = routerModels.find((m) => m.id === model.id);
  const busy =
    action.isPending && action.variables?.id === model.id
      ? action.variables.action
      : null;

  if (!(status.state === "running" && isRouter(status))) {
    return (
      <UnavailableAction reason="Start the server for all models to load this one.">
        <MemoryStickIcon />
        Load now
      </UnavailableAction>
    );
  }
  if (!entry) {
    return (
      <UnavailableAction reason="The server does not list this model yet.">
        <MemoryStickIcon />
        Load now
      </UnavailableAction>
    );
  }
  const loaded =
    entry.state === "loaded" ||
    entry.state === "loading" ||
    entry.state === "sleeping";
  const loading = busy === "load" || entry.state === "loading";
  return (
    <span className="flex flex-col items-end gap-1">
      <Button
        variant={loaded ? "outline" : "default"}
        disabled={busy !== null || entry.state === "loading"}
        onClick={() =>
          action.mutate({ id: model.id, action: loaded ? "unload" : "load" })
        }
      >
        {loaded ? <XIcon /> : <MemoryStickIcon />}
        {busy === "unload"
          ? "Unloading…"
          : loading
            ? "Loading…"
            : loaded
              ? "Unload"
              : "Load now"}
      </Button>
      {action.error && action.variables?.id === model.id ? (
        <span role="alert" className="text-destructive text-xs">
          {action.error.message}
        </span>
      ) : null}
    </span>
  );
}

function ModelServeAction({ model }: { model: LocalModel }) {
  const control = useServerControl(model.id);
  const { status, blocker } = control;
  const serving = servedModelId(status) === model.id;

  let button: ReactNode;
  if (serving && status.state === "running") {
    button = (
      <Button variant="outline" disabled>
        <CheckIcon />
        Serving now
      </Button>
    );
  } else if (serving && status.state === "starting") {
    button = (
      <Button variant="outline" disabled>
        Starting…
      </Button>
    );
  } else if (isBusy(status)) {
    button = (
      <Button variant="outline" disabled>
        {status.state === "starting" ? "Starting…" : "Stopping…"}
      </Button>
    );
  } else if (blocker) {
    button = (
      <UnavailableAction reason={blocker}>
        <PlayIcon />
        Serve this model
      </UnavailableAction>
    );
  } else {
    button = (
      <Button onClick={control.start} disabled={control.pending}>
        <PlayIcon />
        Serve this model
      </Button>
    );
  }
  return (
    <span className="flex flex-col items-end gap-1">
      {button}
      {control.error ? (
        <span role="alert" className="max-w-56 text-destructive text-xs">
          {control.error}
        </span>
      ) : null}
    </span>
  );
}

/** The name apps send in the request's model field to use this model. */
function ModelApiName({ model }: { model: LocalModel }) {
  const { scan } = useModelLibrary();
  const mode = useServeMode();
  const routed = useServer((s) => s.models.find((m) => m.id === model.id));
  const name =
    routed?.alias ??
    apiName(
      model,
      scan.models.filter((m) => m.complete),
    );
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-4 py-3">
      <span>Apps ask for it as</span>
      <code className="min-w-0 truncate rounded-md bg-accent px-2 py-1 font-mono text-xs leading-5">
        {name}
      </code>
      <CopyButton text={name} label="Copy the model name" />
      <span className="text-[13px] text-muted-foreground">
        {mode === "router"
          ? "in the request's model field"
          : "One model at a time: the server answers with it whatever name apps send"}
      </span>
    </div>
  );
}

/** Where the model sits in memory now, or would if it were loaded. */
function ModelMemory({
  model,
  state,
}: {
  model: LocalModel;
  state: ModelStatus;
}) {
  const pc = usePc();
  const colours = useHullColours();
  if (!pc) return null;
  const measured = state.kind === "loaded" ? state.gpuMemory : null;
  return (
    <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <h3 className="font-semibold text-sm">
        {!isHeld(state)
          ? "If you load it"
          : state.kind === "asleep"
            ? "Asleep, loads again on the next request"
            : state.kind === "loading"
              ? "Loading now"
              : pc.hardware.gpu === null
                ? "In memory now"
                : "On the GPU now"}
      </h3>
      <FitYard
        name={modelTitle(model)}
        need={measured ?? memoryNeeded(model.size, false).total}
        measured={measured !== null}
        hardware={pc.hardware}
        colour={colours.get(model.id) ?? 1}
      />
    </section>
  );
}

/** Makes the Free up space dialog know the library's models and loaded set. */
export function ModelLibraryCleanup({ children }: { children: ReactNode }) {
  const { scan, statusOf } = useModelLibrary();
  const loadedIds = new Set(
    scan.models.filter((m) => isHeld(statusOf(m))).map((m) => m.id),
  );
  return (
    <ModelCleanup models={scan.models} loadedIds={loadedIds}>
      {children}
    </ModelCleanup>
  );
}
