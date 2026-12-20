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
import { Badge } from "@/components/ui/badge";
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
import {
  isHeld,
  type ModelStatus,
  modelNote,
  modelStatus,
  noteTone,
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
import { useModelUpdates } from "@/queries/model-updates";
import {
  useDeleteModel,
  useDeletePartial,
  useOpenModelsFolder,
  useRevealModel,
} from "@/queries/models";
import { useModelAction } from "@/queries/server";
import { useLayout } from "@/state/layout";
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

const BUTTON = "h-[34px] rounded-md px-3.5";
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

const DOT_TONES: Record<ModelStatus["kind"], string> = {
  loaded: "bg-success",
  loading: "bg-warning",
  asleep: "bg-warning",
  idle: "bg-muted-foreground/40",
  incomplete: "bg-warning",
  unreadable: "bg-warning",
};

const NOTE_TONES = {
  success: "text-success",
  warning: "text-warning",
  muted: "",
} as const;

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
      <SplitViewListHeader title="Models" count={count}>
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-[15px] -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={search}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter models"
            aria-label="Filter models"
            aria-keyshortcuts={isMac ? "Meta+F" : "Control+F"}
            className="h-[34px] bg-pane pr-14 pl-8"
          />
          <kbd className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 font-mono text-[11px] text-muted-foreground">
            {FIND_KEYS}
          </kbd>
        </div>
        <div className="flex items-center gap-2">
          <ToggleGroup
            aria-label="Show"
            spacing={1}
            value={[filter]}
            onValueChange={(values) => {
              const next = FILTERS.find((value) => value === values[0]);
              if (next) setFilter(next);
            }}
            className="flex-1"
          >
            {FILTERS.map((value) => (
              <ToggleGroupItem
                key={value}
                value={value}
                variant="outline"
                className="h-[26px] min-w-0 rounded-full px-3 text-xs aria-pressed:border-primary aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
              >
                {FILTER_LABELS[value]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Select
            value={sort}
            items={SORT_LABELS}
            onValueChange={(value) => {
              if (isModelSort(value)) setSort(value);
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label="Sort"
              className="h-[26px] text-xs"
            >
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
        <div className="flex items-center gap-2">
          {count > 0 ? <ModelCleanupTrigger /> : <span className="flex-1" />}
          <ModelUpdateCheck onResult={setNotice} />
        </div>
        <p aria-live="polite" className="text-success text-xs empty:hidden">
          {notice}
        </p>
      </SplitViewListHeader>
      <SplitViewListBody>
        {visible.length === 0 && count > 0 ? (
          <p className="px-4 py-[18px] text-muted-foreground leading-normal">
            {query
              ? `No models match “${query}”.`
              : "No model is loaded. Start the server and load one to see it here."}
          </p>
        ) : null}
        <div
          ref={list}
          role="listbox"
          aria-label="Models"
          tabIndex={-1}
          onKeyDown={onKeyDown}
          className="flex flex-col"
        >
          {visible.map((model) => {
            const isSelected = model.id === selected?.id;
            const state = statusOf(model);
            return (
              <button
                key={model.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                data-model-id={model.id}
                onClick={() => select(model.id)}
                className="flex w-full flex-col gap-1 border-b px-4 py-[11px] text-left outline-none [contain-intrinsic-size:auto_58px] [content-visibility:auto] hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-selected:bg-accent-soft"
              >
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`size-[7px] shrink-0 rounded-full ${DOT_TONES[state.kind]}`}
                  />
                  <span className="min-w-0 flex-1 truncate font-semibold">
                    {modelTitle(model)}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {formatBytes(model.size)}
                  </span>
                </span>
                <span className="flex items-center gap-2 pl-[15px] text-muted-foreground text-xs">
                  <span className="font-mono">{modelQuant(model) ?? "—"}</span>
                  <span
                    className={`min-w-0 flex-1 truncate ${NOTE_TONES[noteTone(state)]}`}
                  >
                    {modelNote(model, state)}
                  </span>
                  {updateFor(updates.data, model.id) ? (
                    <Badge className="h-[18px] rounded-md bg-accent-soft px-1.5 text-[11px] text-accent-text">
                      Update
                    </Badge>
                  ) : null}
                  <span className="shrink-0 tabular-nums">
                    {formatLastUsed(model.lastUsed, now)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {children}
      </SplitViewListBody>
      <div className="flex items-center gap-2 border-t px-4 py-2.5 text-muted-foreground text-xs">
        <span className="min-w-0 flex-1 truncate" title={scan.root}>
          {count} {count === 1 ? "model" : "models"} ·{" "}
          {formatBytes(totalSize(scan.models))} in {scan.root}
        </span>
        <Button
          variant="outline"
          size="xs"
          className="h-7 shrink-0 rounded-md"
          onClick={() => open.mutate()}
        >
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
      <h2 className="px-4 py-2 font-semibold text-muted-foreground text-xs">
        Incomplete downloads
      </h2>
      {resume.error ? (
        <p role="alert" className="px-4 pb-2 text-destructive text-xs">
          {resume.error.message}
        </p>
      ) : null}
      {scan.partials.map((partial) => (
        <div
          key={partial.path}
          className="flex items-center gap-2 border-t px-4 py-2.5"
        >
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

const PILL = "rounded-md px-2 py-[3px] font-semibold text-xs";

function StatusPill({
  model,
  state,
}: {
  model: LocalModel;
  state: ModelStatus;
}) {
  switch (state.kind) {
    case "loaded":
      return (
        <span className={`${PILL} bg-success-soft text-success`}>Loaded</span>
      );
    case "loading":
      return (
        <span className={`${PILL} bg-warning-soft text-warning`}>Loading…</span>
      );
    case "asleep":
      return (
        <span className={`${PILL} bg-warning-soft text-warning`}>Asleep</span>
      );
    case "incomplete":
      return (
        <span className={`${PILL} bg-destructive-soft text-destructive`}>
          {model.shardTotal
            ? `${model.files.length} of ${model.shardTotal} parts`
            : "Missing parts"}
        </span>
      );
    case "unreadable":
      return (
        <span className={`${PILL} bg-warning-soft text-warning`}>
          Unreadable
        </span>
      );
    case "idle":
      return null;
  }
}

const CHIP =
  "rounded-md bg-accent-soft px-2 py-[3px] font-semibold text-accent-text text-xs";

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
  const quant = modelQuant(model);
  const gpuMemory = state.kind === "loaded" ? state.gpuMemory : null;
  const facts: { label: string; value: string; tone?: "warning" }[] = [
    { label: "Size", value: formatBytes(model.size) },
    {
      label: "Context",
      value: model.gguf?.contextLength
        ? formatContext(model.gguf.contextLength)
        : "Unknown",
    },
    {
      label: "GPU memory",
      value: gpuMemory === null ? "—" : formatBytes(gpuMemory),
    },
    { label: "Last used", value: formatLastUsed(model.lastUsed, Date.now()) },
  ];
  const origin = [
    model.folder,
    model.gguf?.architecture,
    `changed ${formatAge(model.modified, Date.now())}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <SplitViewDetail>
      <div className="flex flex-col gap-[18px] px-7 py-[22px]">
        <div className="flex items-start gap-2.5">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              {quant ? (
                <span className={`${CHIP} font-mono`}>{quant}</span>
              ) : null}
              {model.gguf?.sizeLabel ? (
                <span className={CHIP}>{model.gguf.sizeLabel}</span>
              ) : null}
              <StatusPill model={model} state={state} />
            </div>
            <h2 className="break-words font-extrabold text-[27px] leading-tight tracking-tight">
              {modelTitle(model)}
            </h2>
            <span className="truncate text-muted-foreground" title={origin}>
              {origin}
            </span>
          </div>
          <Button
            variant="outline"
            className={BUTTON}
            onClick={() => askDelete({ kind: "model", model })}
            aria-keyshortcuts="Delete"
          >
            Delete
            <Kbd className="ml-1">{isMac ? "⌫" : "Del"}</Kbd>
          </Button>
          {model.complete ? (
            <Button
              variant="outline"
              className={BUTTON}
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

        {reveal.error ? (
          <p role="alert" className="text-destructive text-sm">
            {reveal.error.message}
          </p>
        ) : null}
        {model.headerError ? (
          <p className="flex items-center gap-2 text-sm text-warning">
            <AlertTriangleIcon className="size-4 shrink-0" />
            {model.headerError}
          </p>
        ) : null}

        <ModelApiName model={model} />

        <ModelUpdateBanner model={model} />

        <dl className="grid grid-cols-4 overflow-hidden rounded-[10px] border">
          {facts.map((fact, index) => (
            <div
              key={fact.label}
              className={`flex min-w-0 flex-col gap-1 px-4 py-3.5 ${index < facts.length - 1 ? "border-r" : ""}`}
            >
              <dt className="text-muted-foreground text-xs">{fact.label}</dt>
              <dd
                className={`truncate font-semibold text-lg ${fact.tone === "warning" ? "text-warning" : ""}`}
              >
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>

        {model.complete ? (
          <ModelLaunchSettings
            model={model}
            reloadsOnSave={
              isRouterMode && isHeld(state) && state.kind !== "asleep"
            }
          />
        ) : null}

        <section className="flex flex-col gap-2">
          <h3 className="font-bold text-sm">
            {model.files.length === 1 ? "File" : "Files"}
          </h3>
          {model.files.map((file) => (
            <div
              key={file.path}
              className="flex items-center gap-3 rounded-md border px-3 py-[9px]"
            >
              <span
                className="min-w-0 flex-1 truncate font-mono text-xs"
                title={file.path}
              >
                {file.path}
              </span>
              <span className="tabular-nums">{formatBytes(file.size)}</span>
              <span className="w-[110px] text-muted-foreground text-xs">
                Not checked
              </span>
              <Button
                variant="outline"
                size="xs"
                className="h-7 rounded-md"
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
          <AlertDialogTitle className="font-extrabold tracking-tight">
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
      <Button className={BUTTON} onClick={onDiscover}>
        Discover models
      </Button>
      <Button
        variant="outline"
        className={BUTTON}
        onClick={() => open.mutate()}
      >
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
      <UnavailableAction
        reason="Start the server for all models to load this one."
        className={BUTTON}
      >
        <MemoryStickIcon />
        Load now
      </UnavailableAction>
    );
  }
  if (!entry) {
    return (
      <UnavailableAction
        reason="The server does not list this model yet."
        className={BUTTON}
      >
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
        className={BUTTON}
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
      <Button variant="outline" className={BUTTON} disabled>
        <CheckIcon />
        Serving now
      </Button>
    );
  } else if (serving && status.state === "starting") {
    button = (
      <Button variant="outline" className={BUTTON} disabled>
        Starting…
      </Button>
    );
  } else if (isBusy(status)) {
    button = (
      <Button variant="outline" className={BUTTON} disabled>
        {status.state === "starting" ? "Starting…" : "Stopping…"}
      </Button>
    );
  } else if (blocker) {
    button = (
      <UnavailableAction reason={blocker} className={BUTTON}>
        <PlayIcon />
        Serve this model
      </UnavailableAction>
    );
  } else {
    button = (
      <Button
        className={BUTTON}
        onClick={control.start}
        disabled={control.pending}
      >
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
    <div className="flex items-center gap-2.5 rounded-[10px] border bg-pane px-3.5 py-2.5">
      <span className="text-muted-foreground text-[13px]">
        Apps ask for it as
      </span>
      <code className="rounded-md border bg-background px-2 py-[3px] font-mono text-[13px]">
        {name}
      </code>
      <CopyButton text={name} label="Copy the model name" />
      <span className="flex-1 text-muted-foreground text-xs">
        {mode === "router"
          ? "Apps send this in the request's model field."
          : "One model at a time: the server answers with it whatever name apps send."}
      </span>
    </div>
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
