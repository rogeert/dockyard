import { CheckIcon, SearchIcon } from "lucide-react";
import { createContext, type ReactNode, use, useState } from "react";
import { HullChip } from "@/components/hold";
import { ModelLoadButton } from "@/components/server-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
import { useHullColours } from "@/queries/hold";
import { useModelScan } from "@/queries/models";
import { useStartServer } from "@/queries/server";
import { useServer } from "@/state/server";
import { SectionCard, SectionHeading } from "./section-card";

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
      <SectionCard label="Models on the server" className="gap-0 p-0">
        {children}
      </SectionCard>
    </ServerModelsContext>
  );
}

export function ServerModelsHeading() {
  const { rows, mode } = useServerModels();
  const loaded = loadedCount(rows);
  return (
    <div className="px-4 py-3">
      <SectionHeading
        note={
          mode === "router"
            ? `${loaded} of ${rows.length} loaded`
            : `${rows.length} installed`
        }
        aside={<ServerModelsFilter />}
      >
        Models
      </SectionHeading>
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
        className="h-7 w-48 pl-7 text-xs"
      />
    </div>
  );
}

export function ServerModelsTable() {
  const { shown, rows, loading, error, mode, query } = useServerModels();
  if (loading) {
    return (
      <p className="px-4 py-6 text-muted-foreground text-sm">
        Reading the models folder…
      </p>
    );
  }
  if (error) {
    return (
      <p role="alert" className="px-4 py-6 text-destructive text-sm">
        {error}
      </p>
    );
  }
  if (rows.length === 0) {
    return (
      <p className="px-4 py-6 text-muted-foreground text-sm">
        No models installed yet. Download one from Discover and it appears here.
      </p>
    );
  }
  return (
    <div className="max-h-[420px] overflow-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-[46%] pl-4">Model</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">GPU memory</TableHead>
            <TableHead className="pr-4 text-right">
              <span className="sr-only">Action</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((row) => (
            <ModelRowView key={row.id} row={row} mode={mode} />
          ))}
        </TableBody>
      </Table>
      {shown.length === 0 ? (
        <p className="px-4 py-4 text-muted-foreground text-sm">
          No model matches “{query.trim()}”
        </p>
      ) : null}
    </div>
  );
}

function ModelRowView({ row, mode }: { row: ModelRow; mode: ServeMode }) {
  const { models } = useServerModels();
  const colours = useHullColours();
  const model = models.find((m) => m.id === row.id);
  return (
    <TableRow>
      <TableCell className="max-w-0 pl-4">
        <span className="flex min-w-0 items-start gap-2">
          <HullChip
            colour={colours.get(row.id) ?? 1}
            filled={isInMemory(row.status)}
            className="mt-1"
          />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium">{row.title}</span>
            <span className="truncate font-mono text-muted-foreground text-xs">
              {row.alias}
            </span>
          </span>
        </span>
      </TableCell>
      <TableCell>
        <StatusText status={row.status} />
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {row.gpuMemory !== null ? formatBytes(row.gpuMemory) : "–"}
      </TableCell>
      <TableCell className="pr-4 text-right">
        {model ? (
          mode === "router" ? (
            <ModelLoadButton model={model} />
          ) : (
            <ServeButton row={row} />
          )
        ) : null}
      </TableCell>
    </TableRow>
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
  success: "text-foreground",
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

function isInMemory(status: RowStatus): boolean {
  return (
    status.kind === "serving" ||
    (status.kind === "router" &&
      (status.state === "loaded" || status.state === "sleeping"))
  );
}

function StatusText({ status }: { status: RowStatus }) {
  const { label, tone } = pillFor(status);
  return <span className={cn("text-[13px]", TONES[tone])}>{label}</span>;
}

/** Switches the running server to this model; one model at a time. */
function ServeButton({ row }: { row: ModelRow }) {
  const { status } = useServerModels();
  const start = useStartServer();
  if (row.status.kind === "serving") {
    return (
      <Button size="sm" variant="ghost" disabled>
        <CheckIcon />
        Serving
      </Button>
    );
  }
  if (row.status.kind === "offline") {
    return (
      <UnavailableAction
        size="sm"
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
      size="sm"
      variant="outline"
      disabled={start.isPending}
      onClick={() => start.mutate(row.id)}
    >
      {start.isPending && start.variables === row.id ? "Switching…" : "Serve"}
    </Button>
  );
}
