import {
  ChevronDownIcon,
  ChevronUpIcon,
  MemoryStickIcon,
  PlayIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { UnavailableAction } from "@/components/unavailable-action";
import { formatBytes } from "@/domain/bytes";
import { type LocalModel, modelTitle } from "@/domain/models";
import {
  activeModels,
  formatDuration,
  isBusy,
  isRouter,
  type LogLine,
  logTone,
  type RouterModel,
  type ServerStatus,
  STATUS_LABELS,
  servedModelId,
  startBlocker,
} from "@/domain/server";
import type { ServeMode } from "@/domain/settings";
import { formatShortcut, SHORTCUTS } from "@/domain/shortcuts";
import { isMac } from "@/lib/platform";
import { getSettings } from "@/lib/tauri/settings";
import { useNow } from "@/lib/use-now";
import { useModelScan } from "@/queries/models";
import {
  useModelAction,
  useServerCommandPending,
  useStartRouter,
  useStartServer,
  useStopServer,
} from "@/queries/server";
import { useSettings, useUpdateSettings } from "@/queries/settings";
import { useLayout } from "@/state/layout";
import { useServer, useServerPrefs } from "@/state/server";

/** The serve mode chosen in settings; one model until settings load. */
export function useServeMode(): ServeMode {
  return useSettings().data?.server.mode ?? "single";
}

/**
 * Everything a control needs to start or stop the server: for one model,
 * or in router mode for every installed model.
 */
export function useServerControl(preferredModelId?: string | null) {
  const status = useServer((s) => s.status);
  const binaryAvailable = useServer((s) => s.binaryAvailable);
  const lastModelId = useServerPrefs((s) => s.lastModelId);
  const mode = useServeMode();
  const scan = useModelScan();
  const start = useStartServer();
  const startRouter = useStartRouter();
  const stop = useStopServer();
  const pending = useServerCommandPending();

  const targetId = preferredModelId ?? servedModelId(status) ?? lastModelId;
  const target =
    scan.data?.models.find((model) => model.id === targetId) ?? null;
  const installed = (scan.data?.models ?? []).filter((m) => m.complete).length;
  const blocker = startBlocker({
    binaryAvailable,
    status,
    mode,
    model: target,
    installed,
  });
  const error = start.error ?? startRouter.error ?? stop.error;

  return {
    status,
    mode,
    target,
    blocker,
    error: error?.message ?? null,
    start: () => {
      if (mode === "router") startRouter.mutate();
      else if (target) start.mutate(target.id);
    },
    stop: () => stop.mutate(),
    pending,
  };
}

export function ServerStatusBadge({ status }: { status: ServerStatus }) {
  const tone =
    status.state === "running"
      ? "bg-primary text-primary-foreground"
      : status.state === "crashed"
        ? "bg-destructive/15 text-destructive"
        : isBusy(status)
          ? "bg-warning/15 text-warning"
          : "";
  return (
    <Badge variant="secondary" className={`rounded-sm ${tone}`}>
      {STATUS_LABELS[status.state]}
    </Badge>
  );
}

/** How long the server has been ready, ticking while it runs. */
export function ServerUptime({ status }: { status: ServerStatus }) {
  const running = status.state === "running";
  const now = useNow(1000, running);
  if (!running) return null;
  return (
    <span className="text-muted-foreground text-sm tabular-nums">
      up {formatDuration(now - status.readyMs)}
    </span>
  );
}

/** Start or Stop, whichever applies, with the reason when Start cannot run. */
export function ServerStartStop({
  control,
  size = "sm",
  className,
}: {
  control: ReturnType<typeof useServerControl>;
  size?: "sm" | "lg";
  className?: string;
}) {
  const { status, blocker, target, mode } = control;
  if (status.state === "starting" || status.state === "running") {
    // The chosen mode or model differs from what runs: offer to switch.
    const switchLabel =
      mode === "router"
        ? isRouter(status)
          ? null
          : "Serve all models"
        : target !== null && target.id !== servedModelId(status)
          ? `Switch to ${modelTitle(target)}`
          : null;
    if (switchLabel && !blocker) {
      return (
        <Button
          size={size}
          className={className}
          onClick={control.start}
          disabled={control.pending}
        >
          <PlayIcon />
          {switchLabel}
        </Button>
      );
    }
    return (
      <Button
        size={size}
        variant="outline"
        className={`text-destructive ${className ?? ""}`}
        // Stop stays available during a pending switch: Rust cancels it.
        onClick={control.stop}
      >
        <SquareIcon />
        Stop server
      </Button>
    );
  }
  if (isBusy(status)) {
    return (
      <Button size={size} variant="outline" className={className} disabled>
        {STATUS_LABELS[status.state]}…
      </Button>
    );
  }
  if (blocker) {
    return (
      <UnavailableAction reason={blocker} size={size} className={className}>
        <PlayIcon />
        Start server
      </UnavailableAction>
    );
  }
  return (
    <Button
      size={size}
      className={className}
      onClick={control.start}
      disabled={control.pending}
    >
      <PlayIcon />
      {status.state === "crashed" ? "Start again" : "Start server"}
    </Button>
  );
}

const TONE_CLASSES: Record<ReturnType<typeof logTone>, string> = {
  normal: "",
  warning: "text-warning",
  error: "text-destructive",
  dockyard: "text-accent-text",
};

/** Lines drawn at once; the rest stay in memory, reachable by filtering. */
const SHOWN = 1500;

/** The server's output, newest at the bottom, following new lines. */
export function ServerLog() {
  const logs = useServer((s) => s.logs);
  const [filter, setFilter] = useState("");
  const [follow, setFollow] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);

  const needle = filter.trim().toLowerCase();
  const matching = needle
    ? logs.filter((line) => line.text.toLowerCase().includes(needle))
    : logs;
  const shown = matching.slice(-SHOWN);
  const last = shown.at(-1)?.seq;

  // Keep the newest line in view while following.
  useEffect(() => {
    if (follow && last !== undefined && scroller.current) {
      scroller.current.scrollTop = scroller.current.scrollHeight;
    }
  }, [follow, last]);

  return (
    <section
      aria-label="Server output"
      className="flex h-[260px] flex-col border-t"
    >
      <div className="flex items-center gap-2.5 px-4 py-2">
        <h2 className="font-semibold text-sm">Output</h2>
        <span className="text-muted-foreground text-xs">
          {matching.length.toLocaleString("en")} lines
          {matching.length > SHOWN
            ? `, latest ${SHOWN.toLocaleString("en")} shown`
            : ""}
        </span>
        <span className="flex-1" />
        <Input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Filter"
          aria-label="Filter output"
          className="h-7 w-52 text-xs"
        />
        <Toggle
          size="sm"
          variant="outline"
          pressed={follow}
          onPressedChange={setFollow}
          className="aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
        >
          Follow
        </Toggle>
      </div>
      <div
        ref={scroller}
        role="log"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus so it can be scrolled from the keyboard.
        tabIndex={0}
        onWheel={(event) => {
          if (event.deltaY < 0) setFollow(false);
        }}
        className="min-h-0 flex-1 overflow-auto px-4 pb-3 font-mono text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {shown.length === 0 ? (
          <p className="font-sans text-muted-foreground">
            {needle
              ? "No lines match the filter."
              : "Nothing yet. The server's output appears here once it starts."}
          </p>
        ) : (
          shown.map((line) => <LogRow key={line.seq} line={line} />)
        )}
      </div>
    </section>
  );
}

function LogRow({ line }: { line: LogLine }) {
  const time = new Date(line.atMs).toLocaleTimeString("en-GB", {
    hour12: false,
  });
  return (
    <div className="flex gap-3.5 whitespace-pre-wrap break-all">
      <span className="shrink-0 text-muted-foreground">{time}</span>
      <span className={TONE_CLASSES[logTone(line)]}>{line.text}</span>
    </div>
  );
}

/** The button that opens and closes the log, showing its shortcut. */
export function ServerLogToggle() {
  const logOpen = useLayout((s) => s.logOpen);
  const toggleLog = useLayout((s) => s.toggleLog);
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={toggleLog}
      aria-expanded={logOpen}
    >
      {logOpen ? <ChevronDownIcon /> : <ChevronUpIcon />}
      {logOpen ? "Hide output" : "Show output"}
      <Kbd>{formatShortcut(SHORTCUTS.toggleLog, isMac)}</Kbd>
    </Button>
  );
}

const MODE_LABELS: Record<ServeMode, string> = {
  single: "One model",
  router: "All models",
};

/**
 * Chooses between serving one model picked here and serving every model,
 * with apps picking by name. Saved at once; applies on the next start.
 */
export function ServeModeSwitch({ className }: { className?: string }) {
  const settings = useSettings();
  const update = useUpdateSettings();
  const mode = settings.data?.server.mode ?? "single";
  return (
    <ToggleGroup
      aria-label="What the server offers"
      variant="outline"
      size="sm"
      spacing={0}
      className={className}
      value={[mode]}
      disabled={!settings.data || update.isPending}
      onValueChange={async (values) => {
        const next = values[0];
        if (next !== "single" && next !== "router") return;
        if (next === mode) return;
        // Read settings afresh: another window may have changed them, and
        // a stale copy would write the old values back.
        const current = await getSettings().catch(() => null);
        if (!current) return;
        update.mutate({
          ...current,
          server: { ...current.server, mode: next },
        });
      }}
    >
      {(["single", "router"] as const).map((value) => (
        <ToggleGroupItem
          key={value}
          value={value}
          className="px-3 aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
        >
          {MODE_LABELS[value]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** Load or Unload for one model, while the server runs all models. */
export function ModelLoadButton({
  model,
  size = "sm",
}: {
  model: LocalModel;
  size?: "sm" | "xs";
}) {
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
        size={size}
      >
        <MemoryStickIcon />
        Load
      </UnavailableAction>
    );
  }
  if (!entry) {
    return (
      <UnavailableAction
        reason="The server does not list this model yet."
        size={size}
      >
        <MemoryStickIcon />
        Load
      </UnavailableAction>
    );
  }
  const loaded =
    entry.state === "loaded" ||
    entry.state === "loading" ||
    entry.state === "sleeping";
  return (
    <span className="flex flex-col gap-1">
      <Button
        size={size}
        variant="outline"
        disabled={busy !== null || entry.state === "loading"}
        onClick={() =>
          action.mutate({ id: model.id, action: loaded ? "unload" : "load" })
        }
      >
        {loaded ? <XIcon /> : <MemoryStickIcon />}
        {busy === "unload"
          ? "Unloading…"
          : busy === "load" || entry.state === "loading"
            ? "Loading…"
            : loaded
              ? "Unload"
              : "Load"}
      </Button>
      {action.error && action.variables?.id === model.id ? (
        <span className="text-destructive text-xs">{action.error.message}</span>
      ) : null}
    </span>
  );
}

const LOAD_LABELS: Record<RouterModel["state"], string> = {
  unloaded: "Not loaded",
  loading: "Loading…",
  loaded: "Loaded",
  sleeping: "Asleep",
  failed: "Failed to load",
};

/**
 * The models the router holds in memory now, each with Unload. Names are
 * the ones apps send in the request's model field.
 */
export function LoadedModels({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const models = useServer((s) => s.models);
  const scan = useModelScan();
  const action = useModelAction();
  const active = activeModels(models);
  const failed = models.filter((m) => m.state === "failed");
  const shown = [...active, ...failed];

  if (shown.length === 0) {
    return (
      <p className={`text-muted-foreground text-sm ${className ?? ""}`}>
        No model loaded. Apps load one by naming it in the request's model
        field.
      </p>
    );
  }
  return (
    <ul
      aria-label="Loaded models"
      className={`flex flex-col ${className ?? ""}`}
    >
      {shown.map((entry) => {
        const local = scan.data?.models.find((m) => m.id === entry.id);
        const pending = action.isPending && action.variables?.id === entry.id;
        return (
          <li
            key={entry.id}
            className="flex items-center gap-2.5 border-b py-1.5 last:border-b-0"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium text-sm">
                {local ? modelTitle(local) : entry.alias}
              </span>
              {compact ? null : (
                <span className="truncate font-mono text-muted-foreground text-xs">
                  {entry.alias}
                </span>
              )}
            </span>
            <span
              className={`shrink-0 text-xs tabular-nums ${entry.state === "failed" ? "text-destructive" : "text-muted-foreground"}`}
            >
              {entry.state === "loaded" && entry.gpuMemory !== null
                ? `${formatBytes(entry.gpuMemory)} GPU`
                : LOAD_LABELS[entry.state]}
            </span>
            {entry.state === "failed" ? null : (
              <Button
                variant="ghost"
                size="xs"
                disabled={pending || entry.state === "loading"}
                onClick={() =>
                  action.mutate({ id: entry.id, action: "unload" })
                }
              >
                {pending ? "Unloading…" : "Unload"}
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
