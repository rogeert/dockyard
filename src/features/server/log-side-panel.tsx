import { Maximize2Icon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ParsedLog } from "@/domain/logs";
import {
  formatLogTime,
  isIssue,
  type LogLevel,
  logsAsText,
} from "@/domain/logs";
import { cn } from "@/lib/utils";
import { useLayout } from "@/state/layout";
import { CopyAction } from "./copy-action";
import { useParsedLogs } from "./use-parsed-logs";

/** Lines kept in the side panel; the inspector holds the rest. */
const RECENT = 200;

type Show = "all" | "issues" | "errors";

const SHOW_LABELS: Record<Show, string> = {
  all: "All",
  issues: "Issues",
  errors: "Errors",
};

function isShow(value: unknown): value is Show {
  return value === "all" || value === "issues" || value === "errors";
}

function keep(line: ParsedLog, show: Show): boolean {
  if (show === "errors") return line.level === "error";
  if (show === "issues") return isIssue(line);
  return true;
}

const TONES: Record<LogLevel, string> = {
  info: "text-log-foreground",
  warn: "text-warning",
  error: "text-chrome-danger",
};

const chip =
  "h-6 rounded-md px-2 text-xs text-log-muted hover:bg-log-line hover:text-log-foreground aria-pressed:bg-log-line aria-pressed:text-log-foreground";
const iconButton = "text-log-muted hover:bg-log-line hover:text-log-foreground";

/**
 * The latest output beside the other tabs. Clicking a line opens it in the
 * inspector. It is its own panel, dark in both themes like a terminal.
 */
export function LogSidePanel() {
  const all = useParsedLogs();
  const showLogs = useLayout((s) => s.showLogs);
  const [show, setShow] = useState<Show>("all");
  const [follow, setFollow] = useState(true);
  const [active, setActive] = useState<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const listId = useId();

  const lines = all.filter((line) => keep(line, show)).slice(-RECENT);
  const last = lines.at(-1)?.seq;

  // Keep the newest line in view while following.
  useEffect(() => {
    if (follow && last !== undefined && scroller.current) {
      scroller.current.scrollTop = scroller.current.scrollHeight;
    }
  }, [follow, last]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (lines.length === 0) return;
    const index = lines.findIndex((line) => line.seq === active);
    let next: number | null = null;
    if (event.key === "ArrowUp")
      next = index === -1 ? lines.length - 1 : Math.max(0, index - 1);
    else if (event.key === "ArrowDown")
      next = Math.min(lines.length - 1, index + 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = lines.length - 1;
    else if (event.key === "Enter" && active !== null) {
      event.preventDefault();
      showLogs(active);
      return;
    }
    if (next === null) return;
    event.preventDefault();
    const line = lines[next];
    if (!line) return;
    setActive(line.seq);
    setFollow(false);
    scroller.current
      ?.querySelector(`[data-seq="${line.seq}"]`)
      ?.scrollIntoView({ block: "nearest" });
  };

  return (
    <aside
      aria-label="Logs"
      className="flex w-[400px] shrink-0 flex-col overflow-hidden rounded-[14px] bg-log text-log-foreground"
    >
      <div className="flex items-center gap-1.5 border-log-line border-b py-3 pr-2.5 pl-3.5">
        <h2 className="flex-1 font-semibold text-sm">Logs</h2>
        <ToggleGroup
          aria-label="Show"
          size="sm"
          spacing={0.5}
          value={[show]}
          onValueChange={(values) => {
            const next = values[0];
            setShow(isShow(next) ? next : "all");
          }}
        >
          {(Object.keys(SHOW_LABELS) as Show[]).map((value) => (
            <ToggleGroupItem key={value} value={value} className={chip}>
              {SHOW_LABELS[value]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Button
          variant="ghost"
          size="icon-sm"
          className={iconButton}
          aria-label="Open the log inspector"
          title="Open the log inspector"
          onClick={() => showLogs()}
        >
          <Maximize2Icon />
        </Button>
        <CopyAction
          iconOnly
          variant="ghost"
          size="icon-sm"
          className={iconButton}
          label="Copy logs"
          getText={() => logsAsText(lines)}
        />
      </div>
      <div
        ref={scroller}
        role="listbox"
        aria-label="Recent log lines"
        aria-activedescendant={
          active === null ? undefined : `${listId}-${active}`
        }
        tabIndex={0}
        onKeyDown={onKeyDown}
        onWheel={(event) => {
          if (event.deltaY < 0) setFollow(false);
        }}
        className="flex min-h-0 flex-1 flex-col overflow-auto px-3.5 py-2.5 font-mono text-[11.5px] leading-normal outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
      >
        {/* Short logs sit at the bottom, like a terminal. */}
        <span className="flex-1" />
        {lines.length === 0 ? (
          <p className="font-sans text-log-muted text-sm">
            {all.length === 0
              ? "Nothing yet. The server's output appears here once it starts."
              : "No lines match."}
          </p>
        ) : (
          lines.map((line) => (
            // Keys are handled by the list: Enter opens the active line.
            // biome-ignore lint/a11y/useKeyWithClickEvents: see above
            <div
              key={line.seq}
              id={`${listId}-${line.seq}`}
              data-seq={line.seq}
              role="option"
              aria-selected={line.seq === active}
              title="Open in the inspector"
              tabIndex={-1}
              onClick={() => showLogs(line.seq)}
              className="flex cursor-pointer gap-2.5 rounded-sm py-px hover:bg-log-line aria-selected:bg-log-line"
            >
              <span className="shrink-0 text-log-muted tabular-nums">
                {formatLogTime(line.atMs)}
              </span>
              <span className={cn("min-w-0 break-words", TONES[line.level])}>
                {line.message}
              </span>
            </div>
          ))
        )}
      </div>
      <div className="flex items-center gap-2 border-log-line border-t px-3.5 py-2 text-log-muted text-xs">
        <span className="flex-1 truncate tabular-nums">
          {lines.length === RECENT
            ? `Latest ${RECENT} lines`
            : `${lines.length} ${lines.length === 1 ? "line" : "lines"}`}
        </span>
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={follow}
          className={iconButton}
          onClick={() => setFollow(!follow)}
        >
          {follow ? "Following" : "Paused"}
          <span
            aria-hidden="true"
            className={cn(
              "size-2 rounded-full",
              follow ? "bg-success" : "bg-log-muted",
            )}
          />
        </Button>
      </div>
    </aside>
  );
}
