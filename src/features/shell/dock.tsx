import {
  CopyIcon,
  FileTextIcon,
  PlayIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useServerControl } from "@/components/server-controls";
import { Shortcut } from "@/components/shortcut";
import { Sparkline } from "@/components/sparkline";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatBytes } from "@/domain/bytes";
import { countByLevel, NO_FILTER } from "@/domain/logs";
import { modelTitle } from "@/domain/models";
import {
  activeModels,
  formatDuration,
  isBusy,
  type ServerStatus,
  STATUS_LABELS,
} from "@/domain/server";
import { endpointUrl, isLoopback } from "@/domain/settings";
import { SHORTCUTS } from "@/domain/shortcuts";
import { readings, series } from "@/domain/system";
import { watchVisibility } from "@/lib/tauri/window";
import { useNow } from "@/lib/use-now";
import { useParsedLogs } from "@/lib/use-parsed-logs";
import { useModelScan } from "@/queries/models";
import { useModelAction } from "@/queries/server";
import { useSettings } from "@/queries/settings";
import { useSystemSamples } from "@/queries/system";
import { useLayout } from "@/state/layout";
import { useServer } from "@/state/server";
import { useSystem } from "@/state/system";

/** The colour of the status dot: green running, red crashed, amber busy. */
export function statusDotClass(status: ServerStatus): string {
  if (status.state === "running") return "bg-success";
  if (status.state === "crashed") return "bg-destructive";
  if (isBusy(status)) return "bg-warning";
  return "bg-line-strong";
}

const cell = "flex flex-col justify-center gap-1.5 border-r px-3.5";
const label = "font-semibold text-[11.5px] text-muted-foreground";

/**
 * The dock along the bottom of every page: the server's switch and state,
 * what is loaded, the endpoint, live usage and the way to the logs. It is
 * also what keeps live usage flowing while the window is shown.
 */
export function Dock() {
  const [visible, setVisible] = useState(true);
  useEffect(() => watchVisibility(setVisible), []);
  useSystemSamples(visible);

  return (
    <section
      aria-label="Server"
      className="flex h-[84px] shrink-0 items-stretch border-t bg-card px-2"
    >
      <DockServer />
      <DockLoaded />
      <DockEndpoint />
      <DockUsage />
      <DockLogs />
    </section>
  );
}

function DockServer() {
  const control = useServerControl();
  const { status } = control;
  const running = status.state === "running";
  const now = useNow(1000, running);
  const canStop = status.state === "running" || status.state === "starting";
  const mode =
    status.state === "stopped"
      ? control.mode === "router"
        ? "All models"
        : "One model"
      : status.model.mode === "router"
        ? "All models"
        : "One model";
  const note = running
    ? `${mode}, ${formatDuration(now - status.readyMs)}`
    : status.state === "crashed"
      ? status.message
      : mode;

  return (
    <div
      className={`${cell} w-[220px] flex-row items-center justify-start gap-3`}
    >
      <Tooltip>
        <TooltipTrigger
          onClick={canStop ? control.stop : control.start}
          disabled={
            isBusy(status) ||
            (!canStop && (control.blocker !== null || control.pending))
          }
          aria-label={canStop ? "Stop the server" : "Start the server"}
          className="flex size-[38px] shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:opacity-50"
        >
          {canStop ? (
            <SquareIcon className="size-3.5 fill-current" />
          ) : (
            <PlayIcon className="ml-0.5 size-4 fill-current" />
          )}
        </TooltipTrigger>
        <TooltipContent side="top">
          {canStop
            ? "Stop the server"
            : (control.blocker ?? "Start the server")}
          <Shortcut
            keys={canStop ? SHORTCUTS.stopServer : SHORTCUTS.startServer}
          />
        </TooltipContent>
      </Tooltip>
      <div className="min-w-0">
        <div className="flex items-center gap-[7px] font-semibold text-sm">
          <span
            aria-hidden="true"
            className={`size-[7px] shrink-0 rounded-full ${statusDotClass(status)}`}
          />
          {running ? "Serving" : STATUS_LABELS[status.state]}
        </div>
        <div className="truncate text-muted-foreground text-xs">{note}</div>
      </div>
    </div>
  );
}

function DockLoaded() {
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const settings = useSettings();
  const scan = useModelScan();
  const showModel = useLayout((s) => s.showModel);
  const action = useModelAction();
  const maxLoaded = settings.data?.server.router.maxLoaded ?? 2;
  const titleOf = (id: string, fallback: string) => {
    const model = scan.data?.models.find((m) => m.id === id);
    return model ? modelTitle(model) : fallback;
  };

  const active = status.state === "running" || status.state === "starting";
  const router = active && status.model.mode === "router";
  const chips: {
    id: string;
    name: string;
    note: string;
    loading: boolean;
    unload: boolean;
  }[] = !active
    ? []
    : status.model.mode === "single"
      ? [
          {
            id: status.model.id,
            name: titleOf(status.model.id, status.model.name),
            note: "",
            loading: status.state === "starting",
            unload: false,
          },
        ]
      : activeModels(routerModels).map((m) => ({
          id: m.id,
          name: titleOf(m.id, m.alias),
          note: m.gpuMemory === null ? "" : formatBytes(m.gpuMemory),
          loading: m.state === "loading",
          unload: m.state !== "loading",
        }));
  const heading = router
    ? `Loaded ${chips.length} of ${maxLoaded}, least used unloads first`
    : active
      ? "Serving one model"
      : "Nothing loaded";

  return (
    <div className={`${cell} w-[360px] min-w-0`}>
      <span className={label}>{heading}</span>
      <div className="flex min-w-0 gap-1.5 overflow-hidden">
        {chips.length === 0 ? (
          <span className="text-muted-foreground text-xs">
            {active
              ? "Apps load a model by asking for it."
              : "Start the server to load models."}
          </span>
        ) : (
          chips.map((chip) => (
            <span
              key={chip.id}
              className="inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line-strong bg-background pr-1 pl-2.5 font-medium text-[12.5px]"
            >
              <span
                aria-hidden="true"
                className={`size-[7px] rounded-full ${chip.loading ? "bg-warning" : "bg-primary"}`}
              />
              <button
                type="button"
                onClick={() => showModel(chip.id)}
                className="max-w-[120px] truncate outline-none hover:underline focus-visible:underline"
              >
                {chip.name}
              </button>
              <span className="font-normal text-muted-foreground">
                {chip.loading ? "Loading" : chip.note}
              </span>
              {chip.unload ? (
                <button
                  type="button"
                  aria-label={`Unload ${chip.name}`}
                  disabled={
                    action.isPending && action.variables?.id === chip.id
                  }
                  onClick={() =>
                    action.mutate({ id: chip.id, action: "unload" })
                  }
                  className="flex size-5 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <XIcon className="size-3" />
                </button>
              ) : (
                <span className="w-1" />
              )}
            </span>
          ))
        )}
      </div>
    </div>
  );
}

function DockEndpoint() {
  const status = useServer((s) => s.status);
  const settings = useSettings();
  const [copied, setCopied] = useState(false);
  const server =
    status.state === "stopped" ? settings.data?.server : status.model;
  if (!server) return <div className={`${cell} w-[230px]`} />;
  const endpoint = endpointUrl(server);
  const who = isLoopback(server.host)
    ? "This computer only"
    : "Devices on your network";
  return (
    <div className={`${cell} w-[230px]`}>
      <span className={label}>Endpoint, {who.toLowerCase()}</span>
      <div className="flex items-center gap-1.5">
        <span className="truncate font-mono text-[13px]">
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
            className="flex size-7 items-center justify-center rounded-full text-foreground-2 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <CopyIcon className="size-3.5" />
          </TooltipTrigger>
          <TooltipContent side="top">
            {copied ? "Copied" : "Copy the endpoint"}
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}

const METERS = [
  { key: "gpuMemory", label: "GPU memory" },
  { key: "gpu", label: "GPU" },
  { key: "cpu", label: "CPU" },
] as const;

function DockUsage() {
  const history = useSystem((s) => s.history);
  const latest = history.at(-1) ?? null;
  const values = readings(latest);
  return (
    <div className={`${cell} flex-row items-center gap-3.5`}>
      {METERS.map((meter) => {
        const reading = values.find((r) => r.key === meter.key);
        const shown =
          reading && reading.value !== null
            ? meter.key === "gpuMemory" && latest?.gpu
              ? `${formatBytes(latest.gpu.memoryUsed)} of ${formatBytes(latest.gpu.memoryTotal)}`
              : `${reading.display}${reading.unit ? ` ${reading.unit}` : ""}`
            : "Unknown";
        return (
          <div key={meter.key} className="w-[104px]">
            <span className={label}>{meter.label}</span>
            <div className="mt-px mb-0.5 truncate font-semibold text-[13px] tabular-nums">
              {shown}
            </div>
            <Sparkline
              values={series(history, meter.key)}
              tone="gpu"
              className="h-4 w-full"
            />
          </div>
        );
      })}
    </div>
  );
}

function DockLogs() {
  const lines = useParsedLogs();
  const errors = useMemo(() => countByLevel(lines, NO_FILTER).error, [lines]);
  const showLogs = useLayout((s) => s.showLogs);
  return (
    <div className="flex flex-1 items-center justify-center px-3">
      <Tooltip>
        <TooltipTrigger
          render={<Button variant="outline" onClick={() => showLogs()} />}
        >
          <FileTextIcon />
          Logs
          {errors > 0 ? (
            <span className="rounded-full bg-destructive px-1.5 font-bold text-[11px] text-background leading-4">
              {errors}
            </span>
          ) : null}
        </TooltipTrigger>
        <TooltipContent side="top">
          Open the server logs
          <Shortcut keys={SHORTCUTS.logs} />
        </TooltipContent>
      </Tooltip>
    </div>
  );
}
