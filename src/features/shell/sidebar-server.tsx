import { PlayIcon, SquareIcon } from "lucide-react";
import { useServerControl } from "@/components/server-controls";
import { Shortcut } from "@/components/shortcut";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/domain/bytes";
import {
  activeModels,
  formatDuration,
  isBusy,
  type ServerStatus,
  STATUS_LABELS,
} from "@/domain/server";
import { endpointUrl } from "@/domain/settings";
import { SHORTCUTS } from "@/domain/shortcuts";
import { useNow } from "@/lib/use-now";
import { useModelScan } from "@/queries/models";
import { useSettings } from "@/queries/settings";
import { useLayout } from "@/state/layout";
import { useServer } from "@/state/server";
import { AppShellSidebarHeading } from "./app-shell";

/** The colour of the status dot: green running, red crashed, amber busy. */
export function statusDotClass(status: ServerStatus): string {
  if (status.state === "running") return "bg-success";
  if (status.state === "crashed") return "bg-destructive";
  if (isBusy(status)) return "bg-warning";
  return "bg-line-strong";
}

/**
 * The models in memory now, by the name apps use. In router mode the
 * heading also counts them against the limit.
 */
export function SidebarLoadedNow() {
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const settings = useSettings();
  const scan = useModelScan();
  const showModel = useLayout((s) => s.showModel);
  const maxLoaded = settings.data?.server.router.maxLoaded ?? 2;

  const stemOf = (id: string) =>
    scan.data?.models.find((m) => m.id === id)?.stem;
  const running = status.state === "running" || status.state === "starting";
  const router = running && status.model.mode === "router";
  const rows: { id: string; name: string; note: string; loading: boolean }[] =
    !running
      ? []
      : status.model.mode === "single"
        ? [
            {
              id: status.model.id,
              name: stemOf(status.model.id) ?? status.model.name,
              note: "",
              loading: status.state === "starting",
            },
          ]
        : activeModels(routerModels).map((m) => ({
            id: m.id,
            name: m.alias,
            note: m.gpuMemory === null ? "" : formatBytes(m.gpuMemory),
            loading: m.state === "loading",
          }));

  return (
    <>
      <AppShellSidebarHeading
        note={router ? `${rows.length} of ${maxLoaded}` : undefined}
      >
        Loaded on GPU
      </AppShellSidebarHeading>
      {rows.map((row) => (
        <button
          key={row.id}
          type="button"
          onClick={() => showModel(row.id)}
          className="flex h-[26px] w-full shrink-0 items-center gap-2.5 rounded-md pr-2 pl-2.5 text-left text-foreground-2 text-xs outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            aria-hidden="true"
            className={`size-1.5 shrink-0 rounded-full ${row.loading ? "bg-warning" : "bg-success"}`}
          />
          <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">
            {row.name}
          </span>
          <span className="whitespace-nowrap text-muted-foreground">
            {row.loading ? "Loading" : row.note}
          </span>
        </button>
      ))}
      {rows.length === 0 ? (
        <span className="px-2.5 text-muted-foreground text-xs">
          Nothing loaded
        </span>
      ) : null}
    </>
  );
}

function statusTitle(status: ServerStatus): string {
  if (status.state === "running") return "Server running";
  if (status.state === "stopped") return "Server stopped";
  return STATUS_LABELS[status.state];
}

/** The server card at the sidebar's foot: state, endpoint, Start or Stop. */
export function SidebarServerCard() {
  const control = useServerControl();
  const settings = useSettings();
  const { status } = control;
  const running = status.state === "running";
  const now = useNow(1000, running);
  const endpoint =
    status.state === "stopped"
      ? settings.data
        ? endpointUrl(settings.data.server)
        : null
      : endpointUrl(status.model);

  return (
    <div className="mt-auto flex flex-col rounded-lg border px-[11px] py-2.5">
      <div className="flex items-center gap-[7px]">
        <span
          aria-hidden="true"
          className={`size-[7px] shrink-0 rounded-full ${statusDotClass(status)}`}
        />
        <span className="font-semibold text-[12.5px]">
          {statusTitle(status)}
        </span>
        {running ? (
          <span className="ml-auto text-muted-foreground text-xs tabular-nums">
            {formatDuration(now - status.readyMs)}
          </span>
        ) : null}
      </div>
      {endpoint ? (
        <span className="mt-1.5 truncate font-mono text-[11.5px] text-foreground-2">
          {endpoint.replace(/^https?:\/\//, "")}
        </span>
      ) : null}
      <div className="mt-2">
        {status.state === "running" || status.state === "starting" ? (
          <Button
            variant="outline"
            size="sm"
            className="h-[26px] w-full justify-start"
            onClick={control.stop}
          >
            <SquareIcon className="size-3 text-destructive" />
            Stop
            <Shortcut keys={SHORTCUTS.stopServer} className="ml-auto" />
          </Button>
        ) : isBusy(status) ? (
          <Button
            variant="outline"
            size="sm"
            className="h-[26px] w-full"
            disabled
          >
            {STATUS_LABELS[status.state]}…
          </Button>
        ) : (
          <Button
            size="sm"
            className="h-[26px] w-full justify-start"
            onClick={control.start}
            disabled={control.blocker !== null || control.pending}
            title={control.blocker ?? undefined}
          >
            <PlayIcon className="size-3" />
            {status.state === "crashed" ? "Start again" : "Start"}
            <Shortcut
              keys={SHORTCUTS.startServer}
              className="ml-auto border-current bg-transparent text-current opacity-80"
            />
          </Button>
        )}
      </div>
    </div>
  );
}
