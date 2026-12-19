import { CheckIcon, CopyIcon, PlayIcon, SquareIcon } from "lucide-react";
import { useState } from "react";
import { useServeMode, useServerControl } from "@/components/server-controls";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatBytes } from "@/domain/bytes";
import { isActive, receivedBytes } from "@/domain/downloads";
import { modelTitle } from "@/domain/models";
import {
  activeModels,
  formatDuration,
  isBusy,
  type ServerStatus,
  STATUS_LABELS,
  servedLabel,
} from "@/domain/server";
import { endpointUrl } from "@/domain/settings";
import { formatShortcut, SHORTCUTS } from "@/domain/shortcuts";
import { isMac } from "@/lib/platform";
import { useNow } from "@/lib/use-now";
import { useModelScan } from "@/queries/models";
import { useSettings } from "@/queries/settings";
import { useDownloads } from "@/state/downloads";
import { useLayout } from "@/state/layout";
import { useServer } from "@/state/server";
import { useSystem } from "@/state/system";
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
 * The models in memory right now, as a card: each with the GPU memory it
 * takes against the card's total, and empty slots up to the router's limit
 * so the limit is visible.
 */
export function SidebarLoadedNow() {
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const settings = useSettings();
  const scan = useModelScan();
  const showModel = useLayout((s) => s.showModel);
  const gpuTotal = useSystem((s) => s.history.at(-1)?.gpu?.memoryTotal ?? null);
  const maxLoaded = settings.data?.server.router.maxLoaded ?? 2;
  const titleOf = (id: string, fallback: string) => {
    const model = scan.data?.models.find((m) => m.id === id);
    return model ? modelTitle(model) : fallback;
  };

  const running = status.state === "running" || status.state === "starting";
  const router = running && status.model.mode === "router";
  const rows: {
    id: string;
    name: string;
    memory: number | null;
    loading: boolean;
  }[] = !running
    ? []
    : status.model.mode === "single"
      ? [
          {
            id: status.model.id,
            name: titleOf(status.model.id, status.model.name),
            memory: null,
            loading: status.state === "starting",
          },
        ]
      : activeModels(routerModels).map((m) => ({
          id: m.id,
          name: titleOf(m.id, m.alias),
          memory: m.gpuMemory,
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
      <div className="flex flex-col gap-1 rounded-xl bg-chrome-card p-1.5">
        {rows.map((row) => (
          <button
            key={row.id}
            type="button"
            onClick={() => showModel(row.id)}
            className="flex w-full flex-col gap-1.5 rounded-lg px-2.5 py-2 text-left outline-none hover:bg-chrome-raised focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="flex w-full items-center gap-2">
              <span
                aria-hidden="true"
                className={`size-2 shrink-0 rounded-full ${row.loading ? "bg-warning" : "bg-primary"}`}
              />
              <span className="min-w-0 flex-1 truncate font-medium text-chrome-strong text-[13px]">
                {row.name}
              </span>
              <span className="text-chrome-muted text-xs tabular-nums">
                {row.loading
                  ? "Loading"
                  : row.memory === null
                    ? ""
                    : formatBytes(row.memory)}
              </span>
            </span>
            {row.memory !== null && gpuTotal ? (
              <span
                aria-hidden="true"
                className="h-1 w-full overflow-hidden rounded-full bg-chrome-raised-2"
              >
                <span
                  className="block h-full rounded-full bg-primary"
                  style={{
                    width: `${Math.min(100, (row.memory / gpuTotal) * 100)}%`,
                  }}
                />
              </span>
            ) : null}
          </button>
        ))}
        {Array.from({ length: free }, (_, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: empty slots have nothing else to tell them apart.
            key={i}
            className="flex h-9 items-center gap-2 rounded-lg border border-chrome-raised-2 border-dashed px-2.5 text-chrome-muted text-xs"
          >
            Free slot, loads on the next request
          </span>
        ))}
        {rows.length === 0 && free === 0 ? (
          <span className="px-2.5 py-2 text-chrome-muted text-xs leading-relaxed">
            {running
              ? "Nothing loaded yet."
              : "Nothing loaded. Start the server and apps can use your models."}
          </span>
        ) : null}
      </div>
    </>
  );
}

/** Downloads in progress, so they stay in view from any page. */
export function SidebarDownloads() {
  const downloads = useDownloads((s) => s.downloads);
  const showSection = useLayout((s) => s.showSection);
  const going = downloads.filter(
    (d) => isActive(d.state) || d.state.state === "paused",
  );
  if (going.length === 0) return null;
  const shown = going.slice(0, 2);
  return (
    <>
      <AppShellSidebarHeading note={`${going.length}`}>
        Downloading
      </AppShellSidebarHeading>
      <button
        type="button"
        onClick={() => showSection("downloads")}
        className="flex flex-col gap-2.5 rounded-xl bg-chrome-card p-3 text-left outline-none hover:bg-chrome-raised focus-visible:ring-2 focus-visible:ring-primary"
      >
        {shown.map((download) => {
          const received = receivedBytes(download.state, download.total);
          const share =
            download.total > 0 ? Math.min(1, received / download.total) : 0;
          const name = download.file.split("/").at(-1) ?? download.file;
          return (
            <span key={download.id} className="flex flex-col gap-1.5">
              <span className="flex items-center gap-2 text-xs">
                <span className="min-w-0 flex-1 truncate font-mono text-chrome-strong">
                  {name}
                </span>
                <span className="text-chrome-muted tabular-nums">
                  {download.state.state === "paused"
                    ? "Paused"
                    : `${Math.round(share * 100)}%`}
                </span>
              </span>
              <span
                aria-hidden="true"
                className="h-1 w-full overflow-hidden rounded-full bg-chrome-raised-2"
              >
                <span
                  className="block h-full rounded-full bg-primary"
                  style={{ width: `${share * 100}%` }}
                />
              </span>
            </span>
          );
        })}
        {going.length > shown.length ? (
          <span className="text-chrome-muted text-xs">
            and {going.length - shown.length} more
          </span>
        ) : null}
      </button>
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
  const running = status.state === "running";
  const now = useNow(1000, running);
  const [copied, setCopied] = useState(false);
  const endpoint =
    status.state === "stopped"
      ? settings.data
        ? endpointUrl(settings.data.server)
        : null
      : endpointUrl(status.model);
  const detail = running
    ? `${status.model.mode === "router" ? "All models" : "One model"}, up ${formatDuration(now - status.readyMs)}`
    : status.state === "stopped"
      ? mode === "router"
        ? "Will serve all models"
        : "Will serve one model"
      : null;
  const button =
    "inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg px-3 font-semibold text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60";

  return (
    <div className="mt-3 flex flex-col gap-2.5 rounded-xl bg-chrome-card p-3.5">
      <div className="flex items-center gap-2.5">
        <span
          aria-hidden="true"
          className={`size-2.5 shrink-0 rounded-full ${statusDotClass(status)}`}
        />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-semibold text-chrome-strong">
            {shortStatus(status, installed)}
          </span>
          {detail ? (
            <span className="truncate text-chrome-muted text-xs">{detail}</span>
          ) : null}
        </span>
      </div>
      {endpoint ? (
        <div className="flex items-center gap-1 rounded-lg bg-chrome-raised px-2.5 py-1.5">
          <span className="min-w-0 flex-1 truncate font-mono text-[#c4c4ca] text-[11.5px]">
            {endpoint.replace(/^https?:\/\//, "")}
          </span>
          <Tooltip>
            <TooltipTrigger
              aria-label="Copy the endpoint"
              onClick={() => {
                navigator.clipboard
                  .writeText(endpoint)
                  .then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  })
                  .catch(() => {});
              }}
              className="flex size-6 shrink-0 items-center justify-center rounded-md text-chrome-muted outline-none hover:text-chrome-strong focus-visible:ring-2 focus-visible:ring-primary"
            >
              {copied ? (
                <CheckIcon className="size-3.5" />
              ) : (
                <CopyIcon className="size-3.5" />
              )}
            </TooltipTrigger>
            <TooltipContent side="right">
              {copied ? "Copied" : "Copy the endpoint"}
            </TooltipContent>
          </Tooltip>
        </div>
      ) : null}
      {status.state === "running" || status.state === "starting" ? (
        <Tooltip>
          <TooltipTrigger
            onClick={control.stop}
            className={`${button} bg-chrome-raised-2 text-chrome-danger hover:bg-[#3e3e45]`}
          >
            <SquareIcon className="size-3.5 fill-current" />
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
            <PlayIcon className="size-3.5 fill-current" />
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
