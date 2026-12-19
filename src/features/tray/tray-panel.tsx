import { ExternalLinkIcon, PowerIcon } from "lucide-react";
import { createContext, use, useEffect, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import {
  ServerStartStop,
  useServerControl,
} from "@/components/server-controls";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TooltipProvider } from "@/components/ui/tooltip";
import { resolveMode } from "@/domain/appearance";
import { formatBytes } from "@/domain/bytes";
import { meterPercent, meterText } from "@/domain/meter";
import { type LocalModel, modelTitle } from "@/domain/models";
import {
  activeModels,
  isRouter,
  STATUS_LABELS,
  servedModelId,
} from "@/domain/server";
import { endpointUrl } from "@/domain/settings";
import { readings } from "@/domain/system";
import { applyAppearance } from "@/lib/apply-appearance";
import { queryClient } from "@/lib/query-client";
import { hideTrayPanel, quitApp, showMainWindow } from "@/lib/tauri/tray";
import { watchFocus } from "@/lib/tauri/window";
import { useSystemDark } from "@/lib/use-system-dark";
import { queryKeys } from "@/queries/keys";
import { useModelScan } from "@/queries/models";
import { useModelAction, useServerConnection } from "@/queries/server";
import { useSettings } from "@/queries/settings";
import { useSystemSamples } from "@/queries/system";
import { useAppearance } from "@/state/appearance";
import { useServer, useServerPrefs } from "@/state/server";
import { useSystem } from "@/state/system";

const TILES = ["cpu", "memory", "gpu", "gpuMemory"] as const;

const BAR_TONES: Record<(typeof TILES)[number], string> = {
  cpu: "bg-series-cpu",
  memory: "bg-series-ram",
  gpu: "bg-series-gpu",
  gpuMemory: "bg-series-vram",
};

/** The most free slots drawn, so the panel keeps its size. */
const MAX_SLOTS_SHOWN = 4;

const MODE_NAMES = { single: "One model", router: "All models" } as const;

const DOT_TONES = {
  stopped: "bg-muted-foreground",
  starting: "bg-warning",
  running: "bg-success",
  stopping: "bg-warning",
  crashed: "bg-destructive",
} as const;

type TrayContextValue = {
  /** Installed models that can be served. */
  models: LocalModel[];
  /** The model Start uses in single mode. */
  choice: string | null;
  setChoice: (id: string) => void;
};

const TrayContext = createContext<TrayContextValue | null>(null);

function useTray(): TrayContextValue {
  const context = use(TrayContext);
  if (!context) throw new Error("Tray parts must be inside <TrayPanel>.");
  return context;
}

/**
 * The small window that opens from the tray icon: the server and live usage
 * at a glance, without the main window.
 */
export function TrayPanel() {
  const [focused, setFocused] = useState(() => document.hasFocus());
  useServerConnection();
  // Sample only while the panel is open; it hides when it loses focus.
  useSystemSamples(focused);
  const mode = useAppearance((s) => s.mode);
  const accent = useAppearance((s) => s.accent);
  const palette = useAppearance((s) => s.palette);
  const shownMode = resolveMode(mode, useSystemDark());

  const scan = useModelScan();
  const status = useServer((s) => s.status);
  const lastModelId = useServerPrefs((s) => s.lastModelId);
  const [picked, setPicked] = useState<string | null>(null);
  const models = (scan.data?.models ?? []).filter((m) => m.complete);
  const choice =
    picked ?? servedModelId(status) ?? lastModelId ?? models[0]?.id ?? null;

  useEffect(() => {
    const stop = watchFocus((now) => {
      setFocused(now);
      if (now) {
        // The main window may have changed these meanwhile.
        useAppearance.persist.rehydrate();
        useServerPrefs.persist.rehydrate();
        queryClient.invalidateQueries({ queryKey: queryKeys.settings });
        queryClient.invalidateQueries({ queryKey: queryKeys.models });
      }
    });
    // A focus change before the listener was ready would otherwise be lost.
    setFocused(document.hasFocus());
    return stop;
  }, []);

  useEffect(() => {
    applyAppearance(shownMode, accent, palette);
  }, [shownMode, accent, palette]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape that closed an open dropdown is not meant for the panel.
      if (event.key === "Escape" && !event.defaultPrevented) {
        hideTrayPanel().catch(() => {});
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <TrayContext value={{ models, choice, setChoice: setPicked }}>
      <TooltipProvider delay={400}>
        <main className="flex h-screen flex-col overflow-hidden rounded-[12px] border bg-background text-foreground">
          <TrayHeader />
          <TrayServer />
          <TrayUsage />
          <TrayModels />
          <TrayFooter />
        </main>
      </TooltipProvider>
    </TrayContext>
  );
}

function TrayHeader() {
  return (
    <header className="flex items-center gap-[9px] pt-3.5 pr-3.5 pb-2.5 pl-4">
      <svg
        width="20"
        height="20"
        viewBox="0 0 28 28"
        aria-hidden="true"
        className="shrink-0"
      >
        <path d="M4 18h20l-3 6H7z" className="fill-primary" />
        <rect
          x="7"
          y="10"
          width="6"
          height="6"
          rx="1"
          className="fill-foreground"
        />
        <rect
          x="15"
          y="10"
          width="6"
          height="6"
          rx="1"
          className="fill-muted-foreground"
        />
        <rect
          x="11"
          y="3"
          width="6"
          height="6"
          rx="1"
          className="fill-muted-foreground"
        />
      </svg>
      <span className="flex-1 font-bold text-[15px]">Dockyard</span>
      <Button
        variant="ghost"
        className="size-[30px] rounded-full bg-pane p-0 text-muted-foreground"
        aria-label="Open Dockyard"
        title="Open Dockyard"
        onClick={() => showMainWindow()}
      >
        <ExternalLinkIcon />
      </Button>
      <Button
        variant="ghost"
        className="size-[30px] rounded-full bg-pane p-0 text-muted-foreground"
        aria-label="Quit Dockyard"
        title="Quit Dockyard (stops the server)"
        onClick={() => quitApp()}
      >
        <PowerIcon />
      </Button>
    </header>
  );
}

/** The server's state, mode, address and the one Start or Stop button. */
function TrayServer() {
  const { choice } = useTray();
  const settings = useSettings();
  const control = useServerControl(choice);
  const { status, mode } = control;
  const endpoint =
    status.state === "stopped"
      ? settings.data
        ? endpointUrl(settings.data.server)
        : null
      : endpointUrl(status.model);

  return (
    <section
      aria-label="Server"
      className="mx-2.5 flex flex-col gap-2.5 rounded-xl bg-pane p-3.5"
    >
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className={`size-[9px] shrink-0 rounded-full ${DOT_TONES[status.state]}`}
        />
        <span role="status" className="min-w-0 truncate font-bold text-base">
          {STATUS_LABELS[status.state]}
        </span>
        <span className="flex-1" />
        <span className="rounded-md bg-accent-soft px-2 py-[3px] font-semibold text-accent-text text-xs">
          {MODE_NAMES[mode]}
        </span>
      </div>
      {endpoint ? (
        <div className="flex items-center gap-1">
          <span
            className="min-w-0 flex-1 truncate font-mono text-muted-foreground text-xs"
            title={endpoint}
          >
            {endpoint}
          </span>
          <CopyButton text={endpoint} label="Copy endpoint" />
        </div>
      ) : null}
      {control.error || status.state === "crashed" ? (
        <p role="alert" className="text-destructive text-xs">
          {control.error ??
            (status.state === "crashed" ? status.message : null)}
        </p>
      ) : null}
      <ServerStartStop
        control={control}
        size="lg"
        className="h-10 w-full rounded-[10px] font-semibold text-sm"
      />
    </section>
  );
}

function TrayUsage() {
  const history = useSystem((s) => s.history);
  const latest = history.at(-1) ?? null;
  const tiles = readings(latest).filter((r) =>
    TILES.some((key) => key === r.key),
  );
  return (
    <section
      aria-label="Usage"
      className="mx-2.5 mt-2.5 grid grid-cols-2 gap-2"
    >
      {tiles.map((reading) => {
        const tone = TILES.find((key) => key === reading.key);
        const percent = meterPercent(reading);
        return (
          <div
            key={reading.key}
            className="flex flex-col gap-1.5 rounded-xl bg-pane px-3 py-2.5"
          >
            <div className="flex items-baseline justify-between gap-1.5">
              <span className="text-muted-foreground text-xs">
                {reading.label}
              </span>
              <span
                className="font-bold tabular-nums"
                title={
                  reading.value === null
                    ? reading.note
                    : `${reading.display} ${reading.unit}`
                }
              >
                {meterText(reading)}
              </span>
            </div>
            {/* biome-ignore lint/a11y/useSemanticElements: a native meter cannot be given the thin rounded bar. */}
            <div
              role="meter"
              aria-label={reading.label}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(percent)}
              aria-valuetext={meterText(reading)}
              className="h-[5px] overflow-hidden rounded-[3px] bg-border"
            >
              <div
                className={`h-full rounded-[3px] ${tone ? BAR_TONES[tone] : "bg-primary"}`}
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
        );
      })}
    </section>
  );
}

/** Router mode: what is loaded now. Single mode: which model to serve. */
function TrayModels() {
  const { models, choice, setChoice } = useTray();
  const settings = useSettings();
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const scan = useModelScan();
  const action = useModelAction();
  const router = settings.data?.server.mode === "router";
  const running = status.state === "running" && isRouter(status);
  const active = activeModels(routerModels);
  const slots = settings.data?.server.router.maxLoaded ?? 0;
  const free = running
    ? Math.min(MAX_SLOTS_SHOWN, Math.max(0, slots - active.length))
    : 0;

  if (!router) {
    const items = Object.fromEntries(models.map((m) => [m.id, modelTitle(m)]));
    return (
      <section
        aria-label="Model"
        className="flex min-h-0 flex-1 flex-col gap-1.5 px-4 pt-3.5"
      >
        <h2 className="font-semibold text-muted-foreground text-xs">Serving</h2>
        {models.length > 0 ? (
          <Select
            value={choice}
            items={items}
            onValueChange={(value) => {
              if (typeof value === "string") setChoice(value);
            }}
          >
            <SelectTrigger
              aria-label="Model to serve"
              className="h-[34px] w-full bg-background"
            >
              <SelectValue placeholder="Pick a model" />
            </SelectTrigger>
            <SelectContent>
              {models.map((model) => (
                <SelectItem key={model.id} value={model.id}>
                  {modelTitle(model)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p className="text-[13px] text-muted-foreground">
            No models yet. Open Dockyard to download one.
          </p>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="Loaded now"
      className="flex min-h-0 flex-1 flex-col pt-3.5"
    >
      <div className="flex items-center px-4 pb-1.5 font-semibold text-muted-foreground text-xs">
        <h2 className="flex-1">Loaded now</h2>
        {running && slots > 0 ? (
          <span className="font-medium">
            {active.length} of {slots}
          </span>
        ) : null}
      </div>
      <ul className="flex min-h-0 flex-1 flex-col gap-1 overflow-auto px-2">
        {active.map((entry) => {
          const local = scan.data?.models.find((m) => m.id === entry.id);
          const name = local ? modelTitle(local) : entry.alias;
          const pending = action.isPending && action.variables?.id === entry.id;
          return (
            <li
              key={entry.id}
              className="flex h-[38px] shrink-0 items-center gap-2.5 rounded-lg py-0 pr-1.5 pl-2.5"
            >
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full bg-primary"
              />
              <span className="min-w-0 flex-1 truncate font-semibold">
                {name}
              </span>
              <span className="text-muted-foreground text-xs tabular-nums">
                {entry.state === "loaded" && entry.gpuMemory !== null
                  ? formatBytes(entry.gpuMemory)
                  : entry.state === "loading"
                    ? "Loading…"
                    : entry.state === "sleeping"
                      ? "Asleep"
                      : ""}
              </span>
              <Button
                variant="outline"
                className="h-[26px] rounded-md px-[9px] text-xs"
                disabled={pending || entry.state === "loading"}
                onClick={() =>
                  action.mutate({ id: entry.id, action: "unload" })
                }
                aria-label={`Unload ${name}`}
              >
                {pending ? "Unloading…" : "Unload"}
              </Button>
            </li>
          );
        })}
        {Array.from({ length: free }, (_, index) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: identical empty slots have no identity.
            key={index}
            className="mx-0.5 flex h-[38px] shrink-0 items-center rounded-lg border border-line-strong border-dashed px-2.5 text-muted-foreground text-xs"
          >
            Free slot, loads on the next request
          </li>
        ))}
        {active.length === 0 && free === 0 ? (
          <li className="px-2.5 py-2 text-[13px] text-muted-foreground">
            {running
              ? "Nothing loaded. Memory and GPU are free."
              : models.length > 0
                ? `Apps can use any of your ${models.length} models by name.`
                : "No models yet. Open Dockyard to download one."}
          </li>
        ) : null}
      </ul>
    </section>
  );
}

function TrayFooter() {
  return (
    <footer className="mt-2 flex gap-1.5 border-t p-2.5">
      <Button
        variant="secondary"
        className="h-[34px] flex-1 rounded-lg font-medium"
        onClick={() => showMainWindow()}
      >
        Open Dockyard
      </Button>
      <Button
        variant="secondary"
        className="h-[34px] rounded-lg font-medium"
        onClick={() => showMainWindow("settings")}
      >
        Settings
      </Button>
    </footer>
  );
}
