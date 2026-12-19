import {
  ChevronDownIcon,
  ChevronUpIcon,
  PlayIcon,
  SquareIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Toggle } from "@/components/ui/toggle";
import { UnavailableAction } from "@/components/unavailable-action";
import { modelTitle } from "@/domain/models";
import {
  formatDuration,
  isBusy,
  type LogLine,
  logTone,
  type ServerStatus,
  STATUS_LABELS,
  startBlocker,
} from "@/domain/server";
import { formatShortcut, SHORTCUTS } from "@/domain/shortcuts";
import { isMac } from "@/lib/platform";
import { useNow } from "@/lib/use-now";
import { useModelScan } from "@/queries/models";
import {
  useServerCommandPending,
  useStartServer,
  useStopServer,
} from "@/queries/server";
import { useLayout } from "@/state/layout";
import { useServer, useServerPrefs } from "@/state/server";

/** Everything a control needs to start or stop the server for a model. */
export function useServerControl(preferredModelId?: string | null) {
  const status = useServer((s) => s.status);
  const binaryAvailable = useServer((s) => s.binaryAvailable);
  const lastModelId = useServerPrefs((s) => s.lastModelId);
  const scan = useModelScan();
  const start = useStartServer();
  const stop = useStopServer();
  const pending = useServerCommandPending();

  const targetId =
    preferredModelId ??
    (status.state === "stopped" ? lastModelId : status.model.id);
  const target =
    scan.data?.models.find((model) => model.id === targetId) ?? null;
  const blocker = startBlocker({ binaryAvailable, status, model: target });
  const error = start.error ?? stop.error;

  return {
    status,
    target,
    blocker,
    error: error?.message ?? null,
    start: () => {
      if (target) start.mutate(target.id);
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
  const { status, blocker, target } = control;
  if (status.state === "starting" || status.state === "running") {
    const switching = target !== null && target.id !== status.model.id;
    if (switching && !blocker) {
      return (
        <Button
          size={size}
          className={className}
          onClick={control.start}
          disabled={control.pending}
        >
          <PlayIcon />
          Switch to {modelTitle(target)}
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
