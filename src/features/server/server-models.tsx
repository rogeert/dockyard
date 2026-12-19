import { CheckIcon, SearchIcon } from "lucide-react";
import { createContext, type ReactNode, use, useState } from "react";
import { ModelLoadButton } from "@/components/server-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UnavailableAction } from "@/components/unavailable-action";
import { formatBytes } from "@/domain/bytes";
import type { LocalModel } from "@/domain/models";
import { isBusy, type LoadState, type ServerStatus } from "@/domain/server";
import {
  buildModelRows,
  loadedCount,
  type ModelRow,
  type RowStatus,
} from "@/domain/server-models";
import type { ServeMode } from "@/domain/settings";
import { cn } from "@/lib/utils";
import { useModelScan } from "@/queries/models";
import { useStartServer } from "@/queries/server";
import { useServer } from "@/state/server";

type ServerModelsContextValue = {
  mode: ServeMode;
  status: ServerStatus;
  rows: ModelRow[];
  shown: ModelRow[];
  models: LocalModel[];
  loading: boolean;
  error: string | null;
  query: string;
  setQuery: (query: string) => void;
};

const ServerModelsContext = createContext<ServerModelsContextValue | null>(
  null,
);

function useServerModels(): ServerModelsContextValue {
  const context = use(ServerModelsContext);
  if (!context) {
    throw new Error("ServerModels parts must be inside <ServerModels>.");
  }
  return context;
}

/**
 * The models the server offers, with what each is doing. The caller arranges
 * the heading, the filter and the table inside it.
 */
export function ServerModels({
  mode,
  children,
}: {
  mode: ServeMode;
  children: ReactNode;
}) {
  const scan = useModelScan();
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const [query, setQuery] = useState("");
  const models = scan.data?.models ?? [];
  const rows = buildModelRows({ models, routerModels, status, mode });
  const needle = query.trim().toLowerCase();
  const shown = needle
    ? rows.filter(
        (row) =>
          row.title.toLowerCase().includes(needle) ||
          row.alias.toLowerCase().includes(needle),
      )
    : rows;
  return (
    <ServerModelsContext
      value={{
        mode,
        status,
        rows,
        shown,
        models,
        loading: scan.isPending,
        error: scan.error?.message ?? null,
        query,
        setQuery,
      }}
    >
      <section
        aria-label="Models on the server"
        className="flex flex-col gap-1"
      >
        {children}
      </section>
    </ServerModelsContext>
  );
}

export function ServerModelsHeading() {
  const { rows, mode } = useServerModels();
  const loaded = loadedCount(rows);
  return (
    <div className="flex min-h-7 items-center gap-2">
      <h3 className="font-semibold text-[11.5px] text-muted-foreground">
        Models
      </h3>
      <span className="text-muted-foreground text-xs tabular-nums">
        {mode === "router"
          ? `${loaded} of ${rows.length} loaded`
          : `${rows.length} installed`}
      </span>
      <span className="flex-1" />
      <ServerModelsFilter />
    </div>
  );
}

function ServerModelsFilter() {
  const { rows, query, setQuery } = useServerModels();
  // A filter earns its room once the list is longer than a screen.
  if (rows.length < 8) return null;
  return (
    <div className="relative flex items-center self-center">
      <SearchIcon
        aria-hidden="true"
        className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground"
      />
      <Input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Filter models"
        aria-label="Filter models"
        className="h-7 w-40 pl-7 text-xs"
      />
    </div>
  );
}

export function ServerModelsTable() {
  const { shown, rows, loading, error, mode, query } = useServerModels();
  if (loading) {
    return (
      <p className="py-3 text-muted-foreground text-xs">
        Reading the models folder…
      </p>
    );
  }
  if (error) {
    return (
      <p role="alert" className="py-3 text-destructive text-xs">
        {error}
      </p>
    );
  }
  if (rows.length === 0) {
    return (
      <p className="py-3 text-muted-foreground text-xs">
        No models installed yet. Download one from Discover and it appears here.
      </p>
    );
  }
  return (
    <>
      <ul className="max-h-72 overflow-auto border-t">
        {shown.map((row) => (
          <ModelRowView key={row.id} row={row} mode={mode} />
        ))}
      </ul>
      {shown.length === 0 ? (
        <p className="py-3 text-muted-foreground text-xs">
          No model matches “{query.trim()}”.
        </p>
      ) : null}
    </>
  );
}

function ModelRowView({ row, mode }: { row: ModelRow; mode: ServeMode }) {
  const { models } = useServerModels();
  const model = models.find((m) => m.id === row.id);
  return (
    <li className="flex min-h-[34px] items-center gap-2 border-b py-1">
      <span className="min-w-0 flex-1">
        <span
          className="block truncate font-medium text-[12.5px]"
          title={row.alias}
        >
          {row.title}
        </span>
      </span>
      <StatusText status={row.status} gpuMemory={row.gpuMemory} />
      <span className="flex w-16 justify-end">
        {model ? (
          mode === "router" ? (
            <ModelLoadButton model={model} size="xs" />
          ) : (
            <ServeButton row={row} />
          )
        ) : null}
      </span>
    </li>
  );
}

const LOAD_PILL: Record<LoadState, { label: string; tone: Tone }> = {
  unloaded: { label: "Not loaded", tone: "muted" },
  loading: { label: "Loading…", tone: "warning" },
  loaded: { label: "Loaded", tone: "success" },
  sleeping: { label: "Asleep", tone: "muted" },
  failed: { label: "Failed to load", tone: "error" },
};

type Tone = "muted" | "success" | "warning" | "error";

const TONES: Record<Tone, string> = {
  muted: "text-muted-foreground",
  success: "text-accent-text",
  warning: "text-warning",
  error: "text-destructive",
};

function pillFor(status: RowStatus): { label: string; tone: Tone } {
  switch (status.kind) {
    case "offline":
      return { label: "Server stopped", tone: "muted" };
    case "serving":
      return { label: "Serving", tone: "success" };
    case "available":
      return { label: "Not served", tone: "muted" };
    case "router":
      return LOAD_PILL[status.state];
  }
}

function StatusText({
  status,
  gpuMemory,
}: {
  status: RowStatus;
  gpuMemory: number | null;
}) {
  const { label, tone } = pillFor(status);
  return (
    <span className={cn("shrink-0 text-xs tabular-nums", TONES[tone])}>
      {label}
      {gpuMemory !== null ? ` ${formatBytes(gpuMemory)}` : ""}
    </span>
  );
}

/** Switches the running server to this model; one model at a time. */
function ServeButton({ row }: { row: ModelRow }) {
  const { status } = useServerModels();
  const start = useStartServer();
  if (row.status.kind === "serving") {
    return (
      <Button size="xs" variant="ghost" disabled>
        <CheckIcon />
        Serving
      </Button>
    );
  }
  if (row.status.kind === "offline") {
    return (
      <UnavailableAction
        size="xs"
        reason={
          isBusy(status)
            ? "Wait for the server to finish starting or stopping."
            : "Start the server first. It starts with the model picked above."
        }
      >
        Serve
      </UnavailableAction>
    );
  }
  return (
    <Button
      size="xs"
      variant="outline"
      disabled={start.isPending}
      onClick={() => start.mutate(row.id)}
    >
      {start.isPending && start.variables === row.id ? "Switching…" : "Serve"}
    </Button>
  );
}
