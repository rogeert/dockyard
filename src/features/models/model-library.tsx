import {
  AlertTriangleIcon,
  FolderOpenIcon,
  PackageIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react";
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  use,
  useRef,
  useState,
} from "react";
import { CopyButton } from "@/components/copy-button";
import {
  ModelLoadButton,
  ServerStartStop,
  useServeMode,
  useServerControl,
} from "@/components/server-controls";
import {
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
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatBytes } from "@/domain/bytes";
import {
  apiName,
  arrangeModels,
  formatAge,
  formatContext,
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
import { isMac } from "@/lib/platform";
import { useResumePartial } from "@/queries/downloads";
import {
  useDeleteModel,
  useDeletePartial,
  useOpenModelsFolder,
  useRevealModel,
} from "@/queries/models";
import { useServer } from "@/state/server";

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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<ModelSort>("name");
  const [pending, setPending] = useState<DeleteTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const visible = arrangeModels(scan.models, query, sort);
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
    askDelete,
    notice,
    listRef: list,
  } = useModelLibrary();
  const count = scan.models.length;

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
        count={`${count} ${count === 1 ? "model" : "models"}, ${formatBytes(totalSize(scan.models))}`}
      >
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter by name, folder or quantisation"
            aria-label="Filter models"
            className="bg-background pl-8"
          />
        </div>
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
            className="w-full bg-background"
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
        <p aria-live="polite" className="text-success text-xs empty:hidden">
          {notice}
        </p>
      </SplitViewListHeader>
      <SplitViewListBody>
        {visible.length === 0 && count > 0 ? (
          <p className="px-4 py-6 text-center text-muted-foreground text-sm">
            No models match “{query}”.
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
            return (
              <button
                key={model.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                data-model-id={model.id}
                onClick={() => select(model.id)}
                className="flex w-full flex-col gap-1 border-b px-4 py-[11px] text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-selected:bg-accent-soft"
              >
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-semibold">
                    {modelTitle(model)}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {formatBytes(model.size)}
                  </span>
                </span>
                <span className="flex gap-2 text-muted-foreground text-xs">
                  <span className="font-mono">{modelQuant(model) ?? "—"}</span>
                  <ModelNote model={model} />
                </span>
              </button>
            );
          })}
        </div>
        {children}
      </SplitViewListBody>
    </SplitViewList>
  );
}

function ModelNote({ model }: { model: LocalModel }) {
  if (!model.complete) {
    return <span className="text-warning">Missing parts</span>;
  }
  if (model.headerError) {
    return <span className="text-warning">Unreadable header</span>;
  }
  if (model.shardTotal) return <span>{model.shardTotal} parts</span>;
  return <span className="truncate">{model.folder}</span>;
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

export function ModelLibraryDetail() {
  const { scan, selected, askDelete } = useModelLibrary();
  const reveal = useRevealModel();

  if (!selected) {
    return (
      <SplitViewDetail>
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Nothing selected</EmptyTitle>
            <EmptyDescription>
              Pick a model to see its files and details.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </SplitViewDetail>
    );
  }

  const model = selected;
  const quant = modelQuant(model);
  const facts: { label: string; value: string; tone?: "warning" }[] = [
    { label: "Size", value: formatBytes(model.size) },
    {
      label: "Context",
      value: model.gguf?.contextLength
        ? formatContext(model.gguf.contextLength)
        : "Unknown",
    },
    {
      label: "Architecture",
      value: model.gguf?.architecture ?? "Unknown",
    },
    { label: "Checksum", value: "Not checked", tone: "warning" },
  ];

  return (
    <SplitViewDetail>
      <div className="flex flex-col gap-5 px-7 py-6">
        <div className="flex flex-col gap-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              {quant ? (
                <Badge variant="outline" className="rounded-sm font-mono">
                  {quant}
                </Badge>
              ) : null}
              {model.gguf?.sizeLabel ? (
                <Badge variant="outline" className="rounded-sm">
                  {model.gguf.sizeLabel}
                </Badge>
              ) : null}
              {model.complete ? null : (
                <Badge variant="destructive" className="rounded-sm">
                  {model.files.length} of {model.shardTotal} parts
                </Badge>
              )}
            </div>
            <h2 className="break-words font-bold text-[28px] leading-tight">
              {modelTitle(model)}
            </h2>
            <span className="truncate text-muted-foreground text-sm">
              {model.folder ? `${model.folder}, ` : ""}changed{" "}
              {formatAge(model.modified, Date.now())}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <ModelServeButton model={model} />
            <Button
              variant="outline"
              onClick={() => reveal.mutate(model.id)}
              disabled={reveal.isPending}
            >
              <FolderOpenIcon />
              Show in folder
            </Button>
            <Button
              variant="outline"
              onClick={() => askDelete({ kind: "model", model })}
              className="text-destructive"
            >
              <Trash2Icon />
              Delete
              <Kbd className="ml-1">{isMac ? "⌫" : "Del"}</Kbd>
            </Button>
          </div>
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

        <dl className="grid grid-cols-4 overflow-hidden rounded-md border">
          {facts.map((fact, index) => (
            <div
              key={fact.label}
              className={`flex flex-col gap-1 px-4 py-3.5 ${index < facts.length - 1 ? "border-r" : ""}`}
            >
              <dt className="text-muted-foreground text-xs">{fact.label}</dt>
              <dd
                className={`font-heading font-semibold text-lg ${fact.tone === "warning" ? "text-warning" : ""}`}
              >
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
        <ModelApiName model={model} />
        <p className="-mt-2 text-muted-foreground text-xs">
          Dockyard checks SHA-256 for the files it downloads. Files added by
          hand have nothing to check against.
        </p>

        <section className="flex flex-col gap-2">
          <h3 className="font-semibold text-sm">Files</h3>
          <div className="overflow-hidden rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead className="text-right">Size</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {model.files.map((file) => (
                  <TableRow key={file.path}>
                    <TableCell className="font-mono text-xs">
                      {file.path}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatBytes(file.size)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <span className="text-muted-foreground text-xs">
            In <span className="font-mono">{scan.root}</span>
          </span>
        </section>
      </div>
    </SplitViewDetail>
  );
}

/** Confirms a delete, saying exactly what goes and how much space it frees. */
export function ModelLibraryDeleteDialog() {
  const { pending, closeDelete, setNotice, listRef } = useModelLibrary();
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
            This frees {formatBytes(size)} by deleting {fileCount}{" "}
            {fileCount === 1 ? "file" : "files"} from your models folder. They
            are deleted, not moved to the trash.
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
            {busy ? "Deleting…" : `Delete and free ${formatBytes(size)}`}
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
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <PackageIcon />
        </EmptyMedia>
        <EmptyTitle>No models yet</EmptyTitle>
        <EmptyDescription>
          GGUF files in <span className="font-mono text-xs">{scan.root}</span>{" "}
          show up here, including ones you copy in yourself.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex gap-2">
          <Button onClick={onDiscover}>Discover models</Button>
          <Button variant="outline" onClick={() => open.mutate()}>
            Open folder
          </Button>
        </div>
      </EmptyContent>
    </Empty>
  );
}

/**
 * One model: starts, switches to or stops serving it. All models: loads or
 * unloads it in the running server.
 */
function ModelServeButton({ model }: { model: LocalModel }) {
  const mode = useServeMode();
  const control = useServerControl(model.id);
  if (mode === "router") return <ModelLoadButton model={model} />;
  return <ServerStartStop control={control} />;
}

/** The name apps send in the request's model field to use this model. */
function ModelApiName({ model }: { model: LocalModel }) {
  const { scan } = useModelLibrary();
  const routed = useServer((s) => s.models.find((m) => m.id === model.id));
  const name =
    routed?.alias ??
    apiName(
      model,
      scan.models.filter((m) => m.complete),
    );
  return (
    <p className="flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">Name for apps</span>
      <span className="font-mono text-xs">{name}</span>
      <CopyButton text={name} label="Copy the model name" />
    </p>
  );
}
