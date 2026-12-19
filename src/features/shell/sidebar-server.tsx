import { PlayIcon, SquareIcon } from "lucide-react";
import { useServeMode, useServerControl } from "@/components/server-controls";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatBytes } from "@/domain/bytes";
import { modelTitle } from "@/domain/models";
import {
  activeModels,
  isBusy,
  type ServerStatus,
  STATUS_LABELS,
  servedLabel,
} from "@/domain/server";
import { endpointUrl } from "@/domain/settings";
import { formatShortcut, SHORTCUTS } from "@/domain/shortcuts";
import { isMac } from "@/lib/platform";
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
  return "bg-chrome-muted";
}

function useInstalledCount(): number {
  const scan = useModelScan();
  return (scan.data?.models ?? []).filter((m) => m.complete).length;
}

/** "Running · 2 loaded", for the title bar. */
function pillText(status: ServerStatus, loaded: number, installed: number) {
  if (installed === 0 && status.state === "stopped") return "No models";
  if (status.state !== "running") return STATUS_LABELS[status.state];
  return status.model.mode === "router"
    ? `Running · ${loaded} loaded`
    : `Running · ${servedLabel(status.model)}`;
}

/** The server's state at a glance, in the title bar; opens Server. */
export function TitleBarServerPill() {
  const status = useServer((s) => s.status);
  const loaded = activeModels(useServer((s) => s.models)).length;
  const installed = useInstalledCount();
  const showSection = useLayout((s) => s.showSection);
  return (
    <button
      type="button"
      onClick={() => showSection("server")}
      className="inline-flex h-[26px] items-center gap-[7px] whitespace-nowrap rounded-full bg-chrome-raised px-[11px] font-medium text-chrome-strong text-xs outline-none hover:bg-chrome-raised-2 focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span
        aria-hidden="true"
        className={`size-2 rounded-full ${statusDotClass(status)}`}
      />
      {pillText(status, loaded, installed)}
    </button>
  );
}

/**
 * The models in memory right now. In router mode empty slots up to the
 * limit show too, so the limit is visible; one model shows in single mode.
 */
export function SidebarLoadedNow() {
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const settings = useSettings();
  const scan = useModelScan();
  const showModel = useLayout((s) => s.showModel);
  const maxLoaded = settings.data?.server.router.maxLoaded ?? 2;
  const titleOf = (id: string, fallback: string) => {
    const model = scan.data?.models.find((m) => m.id === id);
    return model ? modelTitle(model) : fallback;
  };

  const running = status.state === "running" || status.state === "starting";
  const router = running && status.model.mode === "router";
  const rows: { id: string; name: string; note: string; loading: boolean }[] =
    !running
      ? []
      : status.model.mode === "single"
        ? [
            {
              id: status.model.id,
              name: titleOf(status.model.id, status.model.name),
              note: "",
              loading: status.state === "starting",
            },
          ]
        : activeModels(routerModels).map((m) => ({
            id: m.id,
            name: titleOf(m.id, m.alias),
            note: m.gpuMemory === null ? "" : formatBytes(m.gpuMemory),
            loading: m.state === "loading",
          }));
  const free = router ? Math.max(0, maxLoaded - rows.length) : 0;

  return (
    <>
      <AppShellSidebarHeading
        note={router ? `${rows.length} of ${maxLoaded}` : undefined}
      >
        Loaded now
      </AppShellSidebarHeading>
      {rows.map((row) => (
        <button
          key={row.id}
          type="button"
          onClick={() => showModel(row.id)}
          className="flex h-[26px] w-full shrink-0 items-center gap-2.5 rounded-[7px] px-2 text-left font-medium outline-none hover:bg-chrome-raised hover:text-white focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span
            aria-hidden="true"
            className={`size-2 shrink-0 rounded-full ${row.loading ? "bg-warning" : "bg-primary"}`}
          />
          <span className="min-w-0 flex-1 truncate">{row.name}</span>
          <span className="text-[11px] text-chrome-muted tabular-nums">
            {row.loading ? "Loading" : row.note}
          </span>
        </button>
      ))}
      {Array.from({ length: free }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: empty slots have nothing else to tell them apart.
          key={i}
          className="flex h-[26px] shrink-0 items-center gap-2.5 px-2 font-medium text-chrome-muted"
        >
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full border border-[#6b6b72] border-dashed"
          />
          Free slot
        </span>
      ))}
      {rows.length === 0 && free === 0 ? (
        <span className="flex h-[26px] shrink-0 items-center px-2 font-medium text-chrome-muted">
          Nothing loaded
        </span>
      ) : null}
    </>
  );
}

/** "Running, all models", for the sidebar card. */
function shortStatus(status: ServerStatus, installed: number): string {
  if (installed === 0 && status.state === "stopped") return "No models yet";
  if (status.state !== "running") return STATUS_LABELS[status.state];
  return status.model.mode === "router"
    ? "Running, all models"
    : `Running ${servedLabel(status.model)}`;
}

/** The server card at the sidebar's foot: state, endpoint, Start or Stop. */
export function SidebarServerCard() {
  const control = useServerControl();
  const settings = useSettings();
  const installed = useInstalledCount();
  const mode = useServeMode();
  const { status } = control;
  const endpoint =
    status.state === "stopped"
      ? settings.data
        ? endpointUrl(settings.data.server)
        : null
      : endpointUrl(status.model);
  const button =
    "inline-flex h-[30px] items-center justify-center gap-1.5 rounded-lg px-2.5 font-semibold text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60";

  return (
    <div className="mx-1 mb-1.5 flex flex-col gap-2 rounded-xl bg-chrome-card p-3">
      <div className="flex items-center gap-2 font-semibold text-chrome-strong">
        <span
          aria-hidden="true"
          className={`size-2 shrink-0 rounded-full ${statusDotClass(status)}`}
        />
        <span className="min-w-0 truncate">
          {shortStatus(status, installed)}
        </span>
      </div>
      {endpoint ? (
        <span className="truncate font-mono text-[#9a9aa0] text-[11px]">
          {endpoint}
        </span>
      ) : null}
      {status.state === "running" || status.state === "starting" ? (
        <Tooltip>
          <TooltipTrigger
            onClick={control.stop}
            className={`${button} bg-chrome-raised-2 text-chrome-danger hover:bg-[#3e3e45]`}
          >
            <SquareIcon className="size-3 fill-current" />
            Stop server
          </TooltipTrigger>
          <TooltipContent side="right">
            Stop the server
            <Kbd>{formatShortcut(SHORTCUTS.stopServer, isMac)}</Kbd>
          </TooltipContent>
        </Tooltip>
      ) : isBusy(status) ? (
        <button
          type="button"
          disabled
          className={`${button} bg-chrome-raised-2 text-[#9a9aa0]`}
        >
          {STATUS_LABELS[status.state]}…
        </button>
      ) : (
        <Tooltip>
          <TooltipTrigger
            onClick={control.start}
            disabled={control.blocker !== null || control.pending}
            className={`${button} bg-primary text-primary-foreground hover:bg-primary/90`}
          >
            <PlayIcon className="size-3 fill-current" />
            {status.state === "crashed" ? "Start again" : "Start server"}
          </TooltipTrigger>
          <TooltipContent side="right">
            {control.blocker ??
              (mode === "router"
                ? "Serve every installed model"
                : "Serve the chosen model")}
            <Kbd>{formatShortcut(SHORTCUTS.startServer, isMac)}</Kbd>
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
