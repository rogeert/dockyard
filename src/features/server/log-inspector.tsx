import { useMutation } from "@tanstack/react-query";
import { ChevronDownIcon, DownloadIcon, SearchIcon } from "lucide-react";
import {
  createContext,
  type ReactNode,
  use,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Shortcut } from "@/components/shortcut";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { AppError } from "@/domain/app-error";
import {
  buildTimeline,
  countByLevel,
  filterLogs,
  formatLogTime,
  formatSpan,
  highlight,
  isFiltered,
  isPortInUse,
  LEVEL_LABELS,
  type LevelFilter,
  type LogFilter,
  type LogLevel,
  listSources,
  logLineJson,
  NO_FILTER,
  type ParsedLog,
  type SourceChip,
  type TimelineBucket,
  windowLines,
} from "@/domain/logs";
import { MAX_PORT } from "@/domain/settings";
import { AppShellInspector } from "@/features/shell/app-shell";
import { exportServerLog } from "@/lib/tauri/server";
import { useParsedLogs } from "@/lib/use-parsed-logs";
import { cn } from "@/lib/utils";
import { useSettings } from "@/queries/settings";
import { useLayout } from "@/state/layout";
import { CopyAction } from "./copy-action";
import { useSaveSettings, useStartNow } from "./server-actions";

/** Lines drawn at once; the rest stay in memory, reachable by filtering. */
const SHOWN = 500;

/** Bars in the histogram; thin enough to read as a shape, wide enough to click. */
const TIMELINE_BARS = 48;

type InspectorContextValue = {
  all: ParsedLog[];
  filter: LogFilter;
  setQuery: (query: string) => void;
  setLevel: (level: LevelFilter) => void;
  setSource: (source: string) => void;
  filtered: ParsedLog[];
  shown: ParsedLog[];
  counts: Record<LevelFilter, number>;
  sources: SourceChip[];
  timeline: TimelineBucket[];
  selected: ParsedLog | null;
  select: (seq: number | null) => void;
  /** Clears the filters and brings the selected line into view. */
  showAround: () => void;
  revealTick: number;
  follow: boolean;
  setFollow: (follow: boolean) => void;
  wrap: boolean;
  setWrap: (wrap: boolean) => void;
  /** Saving the output to a file, and what came of it. */
  exported: {
    run: () => void;
    pending: boolean;
    note: string | null;
    failed: boolean;
  };
};

const InspectorContext = createContext<InspectorContextValue | null>(null);

function useInspector(): InspectorContextValue {
  const context = use(InspectorContext);
  if (!context) {
    throw new Error("LogInspector parts must be inside <LogInspector>.");
  }
  return context;
}

/**
 * Owns the filters, the selection and the follow and wrap switches for the
 * output. The caller arranges the filter bar, timeline, lines and detail inside it.
 */
export function LogInspector({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const all = useParsedLogs();
  const selectedSeq = useLayout((s) => s.logSelection);
  const selectLogLine = useLayout((s) => s.selectLogLine);
  const [filter, setFilter] = useState<LogFilter>(NO_FILTER);
  // Typing stays quick while thousands of lines are filtered behind it.
  const deferred = useDeferredValue(filter);
  // A line opened from another screen is to be read, not scrolled past.
  const [follow, setFollow] = useState(selectedSeq === null);
  const [wrap, setWrap] = useState(false);
  const [revealTick, setRevealTick] = useState(0);

  // A line chosen elsewhere (another screen, the dock) is to be read too.
  useEffect(() => {
    if (selectedSeq !== null) setFollow(false);
  }, [selectedSeq]);

  const filtered = useMemo(() => filterLogs(all, deferred), [all, deferred]);
  const counts = useMemo(() => countByLevel(all, deferred), [all, deferred]);
  const sources = useMemo(() => listSources(all), [all]);
  const timeline = useMemo(
    () => buildTimeline(filtered, TIMELINE_BARS),
    [filtered],
  );
  const selected = useMemo(
    () => all.find((line) => line.seq === selectedSeq) ?? null,
    [all, selectedSeq],
  );
  const shown = useMemo(
    () => windowLines(filtered, SHOWN, follow ? null : selectedSeq),
    [filtered, follow, selectedSeq],
  );

  const exportMutation = useMutation<string | null, AppError>({
    mutationFn: exportServerLog,
  });
  const exportNote = exportMutation.error
    ? exportMutation.error.message
    : exportMutation.data
      ? `Saved to ${exportMutation.data}`
      : exportMutation.isSuccess
        ? "Export cancelled."
        : null;

  const value: InspectorContextValue = {
    exported: {
      run: () => exportMutation.mutate(),
      pending: exportMutation.isPending,
      note: exportNote,
      failed: exportMutation.error !== null,
    },
    all,
    filter,
    setQuery: (query) => setFilter((f) => ({ ...f, query })),
    setLevel: (level) => setFilter((f) => ({ ...f, level })),
    setSource: (source) => setFilter((f) => ({ ...f, source })),
    filtered,
    shown,
    counts,
    sources,
    timeline,
    selected,
    select: (seq) => {
      selectLogLine(seq);
      if (seq !== null) setFollow(false);
    },
    showAround: () => {
      setFilter(NO_FILTER);
      setFollow(false);
      setRevealTick((n) => n + 1);
    },
    revealTick,
    follow,
    setFollow,
    wrap,
    setWrap,
  };

  return (
    <InspectorContext value={value}>
      <div className={cn("flex min-h-0 flex-1 flex-col", className)}>
        {children}
      </div>
    </InspectorContext>
  );
}

/** The filter row: the parts the caller puts inside sit in one hairline-bordered line. */
export function LogInspectorBar({ children }: { children: ReactNode }) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 flex">
      {children}
    </div>
  );
}

/** Search box with the number of matching lines; Ctrl F focuses it. */
export function LogInspectorSearch() {
  const { filter, setQuery, filtered, all } = useInspector();
  const input = useRef<HTMLInputElement>(null);
  const searching = filter.query.trim() !== "";

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="relative flex w-64 max-w-full items-center">
      <SearchIcon
        aria-hidden="true"
        className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground"
      />
      <Input
        ref={input}
        type="search"
        value={filter.query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Filter lines"
        aria-label="Filter log lines"
        aria-keyshortcuts="Control+F Meta+F"
        className="h-7 border-line-strong pr-14 pl-8 text-[13px] [&::-webkit-search-cancel-button]:appearance-none"
      />
      <span className="absolute right-1.5 flex items-center">
        {searching ? (
          <span
            aria-live="polite"
            className="pointer-events-none text-muted-foreground text-xs tabular-nums"
          >
            {filtered.length.toLocaleString("en")}/
            {all.length.toLocaleString("en")}
          </span>
        ) : (
          <Shortcut keys={["Mod", "F"]} className="pointer-events-none" />
        )}
      </span>
    </div>
  );
}

const LEVEL_CHIPS: { value: LogLevel; dot: string }[] = [
  { value: "info", dot: "bg-muted-foreground" },
  { value: "warn", dot: "bg-warning" },
  { value: "error", dot: "bg-destructive" },
];

/** Info, Warning and Error toggles with how many lines each holds. */
export function LogInspectorLevels() {
  const { filter, setLevel, counts } = useInspector();
  return (
    <fieldset aria-label="Level" className="m-0 flex gap-1.5 border-0 p-0">
      {LEVEL_CHIPS.map((chip) => {
        const on = filter.level === chip.value;
        return (
          <Button
            key={chip.value}
            variant="outline"
            size="sm"
            aria-pressed={on}
            // Pressing the chosen level again goes back to every level.
            onClick={() => setLevel(on ? "all" : chip.value)}
            className="border-border bg-rail font-medium text-[12.5px] aria-pressed:border-line-strong aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
          >
            <span
              aria-hidden="true"
              className={cn("size-[7px] rounded-full", chip.dot)}
            />
            {LEVEL_LABELS[chip.value]}
            <span className="font-normal text-muted-foreground tabular-nums">
              {counts[chip.value].toLocaleString("en")}
            </span>
          </Button>
        );
      })}
    </fieldset>
  );
}

/** A menu of the sources present: the server, each model, requests, Dockyard. */
export function LogInspectorSources() {
  const { filter, setSource, sources } = useInspector();
  const current = sources.find((source) => source.key === filter.source);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            className="font-medium text-[12.5px]"
          />
        }
      >
        {current ? current.label : "All sources"}
        <span className="font-normal text-muted-foreground tabular-nums">
          {sources.length}
        </span>
        <ChevronDownIcon aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-48">
        <DropdownMenuRadioGroup
          value={filter.source}
          onValueChange={(value) => setSource(value)}
        >
          <DropdownMenuRadioItem value="all">All sources</DropdownMenuRadioItem>
          {sources.map((source) => (
            <DropdownMenuRadioItem key={source.key} value={source.key}>
              {source.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "1,298 lines", or how many of them are drawn when the list is cut. */
export function LogInspectorCount() {
  const { shown, filtered } = useInspector();
  return (
    <span className="ml-auto text-muted-foreground text-xs tabular-nums">
      {shown.length < filtered.length
        ? `Latest ${shown.length.toLocaleString("en")} of ${filtered.length.toLocaleString("en")} lines`
        : `${filtered.length.toLocaleString("en")} ${filtered.length === 1 ? "line" : "lines"}`}
    </span>
  );
}

/** Switches for keeping the newest line in view and for wrapping long lines. */
export function LogInspectorFollow() {
  const { follow, setFollow, wrap, setWrap } = useInspector();
  const followId = useId();
  const wrapId = useId();
  return (
    <>
      <span className="inline-flex items-center gap-2">
        <Switch id={wrapId} checked={wrap} onCheckedChange={setWrap} />
        <label
          htmlFor={wrapId}
          className="font-medium text-[13px] text-foreground-2"
        >
          Wrap
        </label>
      </span>
      <span className="inline-flex items-center gap-2">
        <Switch id={followId} checked={follow} onCheckedChange={setFollow} />
        <label
          htmlFor={followId}
          className="font-medium text-[13px] text-foreground-2"
        >
          Follow
        </label>
      </span>
    </>
  );
}

/** Saves the output to a file; says where it went. */
export function LogInspectorExport() {
  const { exported } = useInspector();
  return (
    <>
      {exported.note ? (
        <span
          role={exported.failed ? "alert" : "status"}
          className={cn(
            "max-w-72 truncate text-xs",
            exported.failed ? "text-destructive" : "text-muted-foreground",
          )}
          title={exported.note}
        >
          {exported.note}
        </span>
      ) : null}
      <Button
        variant="outline"
        size="sm"
        disabled={exported.pending}
        onClick={exported.run}
      >
        <DownloadIcon />
        {exported.pending ? "Exporting…" : "Export"}
      </Button>
    </>
  );
}

const BAR_TONES: Record<LogLevel, string> = {
  info: "bg-line-strong",
  warn: "bg-warning",
  error: "bg-destructive",
};

function bucketTitle(bucket: TimelineBucket): string {
  const worst =
    bucket.worst === "info" ? "" : `, worst: ${LEVEL_LABELS[bucket.worst]}`;
  return `${formatLogTime(bucket.startMs)}, ${bucket.count} ${bucket.count === 1 ? "event" : "events"}${worst}`;
}

/** Events over the run as a histogram; warnings and errors are coloured, a click selects the bar's first notable line. */
export function LogInspectorTimeline() {
  const { timeline, select } = useInspector();
  const peak = Math.max(1, ...timeline.map((bucket) => bucket.count));
  const first = timeline[0];
  const last = timeline.at(-1);
  const middle = timeline[Math.floor(timeline.length / 2)];
  return (
    <section
      aria-label={
        first
          ? `Events per ${formatSpan(first.endMs - first.startMs)}`
          : "Events over time"
      }
      className="flex shrink-0 flex-col gap-1"
    >
      {timeline.length === 0 ? (
        <p className="py-2 text-muted-foreground text-xs">
          Events appear here once the server prints something.
        </p>
      ) : (
        <>
          <div className="flex h-11 items-end gap-0.5">
            {timeline.map((bucket) => (
              <button
                key={bucket.startMs}
                type="button"
                title={bucketTitle(bucket)}
                aria-label={bucketTitle(bucket)}
                disabled={bucket.firstNotableSeq === null}
                onClick={() => select(bucket.firstNotableSeq)}
                className="group flex h-full min-w-0 flex-1 items-end rounded-[2px] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
              >
                <span
                  className={cn(
                    "w-full rounded-t-[2px] group-enabled:group-hover:opacity-80",
                    bucket.count === 0
                      ? "h-px bg-border"
                      : BAR_TONES[bucket.worst],
                  )}
                  style={
                    bucket.count === 0
                      ? undefined
                      : {
                          height: `${Math.max(8, (bucket.count / peak) * 100)}%`,
                        }
                  }
                />
              </button>
            ))}
          </div>
          <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
            <span>{first ? formatLogTime(first.startMs) : ""}</span>
            <span>{middle ? formatLogTime(middle.startMs) : ""}</span>
            <span>{last ? formatLogTime(last.endMs) : ""}</span>
          </div>
        </>
      )}
    </section>
  );
}

const LEVEL_TEXT: Record<LogLevel, string> = {
  info: "text-muted-foreground",
  warn: "text-warning",
  error: "text-destructive",
};

const LEVEL_CODE: Record<LogLevel, string> = {
  info: "INF",
  warn: "WRN",
  error: "ERR",
};

const LEVEL_PILLS: Record<LogLevel, string> = {
  info: "bg-rail text-foreground-2",
  warn: "bg-warning text-background",
  error: "bg-destructive text-background",
};

function Marked({ text, query }: { text: string; query: string }) {
  const parts = highlight(text, query);
  return (
    <>
      {parts.map((part, index) =>
        part.hit ? (
          <mark
            // The parts of one string have no identity beyond their order.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            key={index}
            className="rounded-[2px] bg-accent-soft px-px text-accent-text"
          >
            {part.text}
          </mark>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

const ROW_COLUMNS =
  "flex items-start gap-3 px-2 font-mono text-[11.5px] leading-6";

/** The matching lines, newest at the bottom. Arrow keys move the selection. */
export function LogInspectorLines({ className }: { className?: string }) {
  const {
    shown,
    all,
    filter,
    selected,
    select,
    follow,
    setFollow,
    wrap,
    revealTick,
  } = useInspector();
  const scroller = useRef<HTMLDivElement>(null);
  const listId = useId();
  const last = shown.at(-1)?.seq;
  const selectedSeq = selected?.seq ?? null;

  // Keep the newest line in view while following.
  useEffect(() => {
    if (follow && last !== undefined && scroller.current) {
      scroller.current.scrollTop = scroller.current.scrollHeight;
    }
  }, [follow, last]);

  // Bring a line chosen elsewhere (timeline, another screen) into view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: revealTick asks to scroll again to the same line.
  useEffect(() => {
    if (selectedSeq === null || !scroller.current) return;
    scroller.current
      .querySelector(`[data-seq="${selectedSeq}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedSeq, revealTick]);

  const move = (event: React.KeyboardEvent) => {
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key) || shown.length === 0) return;
    event.preventDefault();
    const index = shown.findIndex((line) => line.seq === selectedSeq);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? shown.length - 1
          : event.key === "ArrowDown"
            ? Math.min(shown.length - 1, index + 1)
            : index === -1
              ? shown.length - 1
              : Math.max(0, index - 1);
    const line = shown[next];
    if (line) select(line.seq);
  };

  return (
    <div className={cn("flex min-h-40 min-w-0 flex-1 flex-col", className)}>
      <div
        aria-hidden="true"
        className={cn(
          ROW_COLUMNS,
          "h-[26px] shrink-0 items-center font-sans text-muted-foreground text-xs",
        )}
      >
        <span className="w-[88px] shrink-0">Time</span>
        <span className="w-[30px] shrink-0">Level</span>
        <span className="w-[72px] shrink-0">Source</span>
        <span>Message</span>
      </div>
      <div
        ref={scroller}
        role="listbox"
        aria-label="Log lines"
        aria-activedescendant={
          selectedSeq === null ? undefined : `${listId}-${selectedSeq}`
        }
        tabIndex={0}
        onKeyDown={move}
        onWheel={(event) => {
          if (event.deltaY < 0) setFollow(false);
        }}
        className="min-h-0 flex-1 overflow-auto pb-1 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {shown.length === 0 ? (
          <p className="p-5 text-muted-foreground text-sm">
            {all.length === 0
              ? "Nothing yet. The server's output appears here once it starts."
              : isFiltered(filter)
                ? "No lines match. Clear the search or pick another level."
                : "No lines."}
          </p>
        ) : (
          shown.map((line) => (
            // Keys are handled by the list, which moves the selection.
            // biome-ignore lint/a11y/useKeyWithClickEvents: see above
            <div
              key={line.seq}
              id={`${listId}-${line.seq}`}
              data-seq={line.seq}
              role="option"
              aria-selected={line.seq === selectedSeq}
              tabIndex={-1}
              onClick={() => select(line.seq)}
              className={cn(
                ROW_COLUMNS,
                "cursor-default hover:bg-pane aria-selected:bg-accent-soft aria-selected:shadow-[inset_2px_0_0_var(--primary)]",
                line.level === "error" && "bg-destructive-soft",
                !wrap && "h-6 items-center",
              )}
            >
              <span className="w-[88px] shrink-0 text-muted-foreground tabular-nums">
                {formatLogTime(line.atMs)}
              </span>
              <span
                className={cn(
                  "w-[30px] shrink-0 font-medium",
                  LEVEL_TEXT[line.level],
                )}
              >
                {LEVEL_CODE[line.level]}
              </span>
              <span className="w-[72px] shrink-0 truncate text-foreground-2">
                {line.sourceLabel}
              </span>
              <span
                className={cn(
                  "min-w-0 flex-1",
                  wrap ? "whitespace-pre-wrap break-words" : "truncate",
                )}
              >
                <Marked text={line.message} query={filter.query} />
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/** The selected line in full, in the page's inspector: what it means, fixes, nearby lines, ways to copy it. */
export function LogInspectorDetail() {
  const { selected, all, select, showAround } = useInspector();
  const showServerTab = useLayout((s) => s.showServerTab);
  const settings = useSettings();
  const { save, pending } = useSaveSettings();
  const { startIn } = useStartNow();
  const index = selected ? all.findIndex((l) => l.seq === selected.seq) : -1;
  const around =
    index === -1 ? [] : all.slice(Math.max(0, index - 2), index + 3);
  const port = settings.data?.server.port ?? null;
  const canMovePort =
    selected !== null &&
    port !== null &&
    port < MAX_PORT &&
    isPortInUse(selected.message);
  return (
    <AppShellInspector label="Log line detail">
      <span className="font-semibold text-[11.5px] text-muted-foreground">
        Log line
      </span>
      {selected ? (
        <>
          <div className="flex items-center gap-2 text-xs">
            <span
              className={cn(
                "inline-flex h-5 items-center rounded px-1.5 font-bold text-[11px]",
                LEVEL_PILLS[selected.level],
              )}
            >
              {LEVEL_LABELS[selected.level]}
            </span>
            <span className="font-mono text-foreground-2">
              {formatLogTime(selected.atMs)}
            </span>
            <span className="truncate text-muted-foreground">
              {selected.sourceLabel}
            </span>
          </div>
          <p className="break-words rounded-lg border bg-background p-2.5 font-mono text-xs leading-relaxed">
            {selected.message}
          </p>
          {selected.hint ? (
            <div
              className={cn(
                "rounded-r-lg border-l-[3px] bg-background py-2.5 pr-3 pl-3",
                selected.level === "error"
                  ? "border-destructive"
                  : "border-warning",
              )}
            >
              <h3 className="mb-1 font-semibold text-[12.5px]">
                What happened
              </h3>
              <p className="text-[12.5px] text-foreground-2 leading-normal">
                {selected.hint}
              </p>
            </div>
          ) : null}
          {selected.fields.length > 0 ? (
            <dl className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-x-2.5 gap-y-1.5 text-xs">
              {selected.fields.map((field) => (
                <FieldRow
                  key={`${field.label}:${field.value}`}
                  label={field.label}
                  value={field.value}
                />
              ))}
            </dl>
          ) : null}
          {canMovePort || selected.hint ? (
            <div className="flex flex-col gap-1.5">
              <h3 className="font-semibold text-[11.5px] text-muted-foreground">
                What to try
              </h3>
              {canMovePort && port !== null ? (
                <Button
                  variant="outline"
                  disabled={pending}
                  className="justify-between"
                  onClick={async () => {
                    const saved = await save((current) => ({
                      ...current,
                      server: { ...current.server, port: port + 1 },
                    }));
                    startIn(saved.server.mode);
                  }}
                >
                  Use port {port + 1}
                  <span className="font-normal text-muted-foreground">
                    restarts the server
                  </span>
                </Button>
              ) : null}
              {selected.hint ? (
                <Button
                  variant="outline"
                  className="justify-start"
                  onClick={() => showServerTab("flags")}
                >
                  Open launch options
                </Button>
              ) : null}
            </div>
          ) : null}
          {around.length > 0 ? (
            <div>
              <h3 className="mb-1 font-semibold text-[11.5px] text-muted-foreground">
                Lines around it
              </h3>
              <ul className="flex flex-col font-mono text-[11px] text-muted-foreground">
                {around.map((line) => (
                  <li key={line.seq}>
                    <button
                      type="button"
                      onClick={() => select(line.seq)}
                      aria-current={line.seq === selected.seq}
                      className={cn(
                        "flex w-full items-baseline gap-2 rounded-sm py-0.5 text-left outline-none hover:bg-rail focus-visible:ring-2 focus-visible:ring-ring",
                        line.seq === selected.seq && LEVEL_TEXT[line.level],
                      )}
                    >
                      <span className="shrink-0">
                        {formatLogTime(line.atMs)}
                      </span>
                      <span className="truncate">{line.message}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="mt-auto flex flex-wrap gap-2 pt-2">
            <CopyAction
              size="default"
              className="flex-1"
              getText={() => selected.raw}
            >
              Copy line
            </CopyAction>
            <CopyAction
              size="default"
              className="flex-1"
              getText={() => logLineJson(selected)}
            >
              Copy as JSON
            </CopyAction>
            <Button variant="outline" className="w-full" onClick={showAround}>
              Show in full log
            </Button>
          </div>
        </>
      ) : (
        <p className="text-muted-foreground text-sm">
          Pick a line, or a bar in the histogram, to see it in full.
        </p>
      )}
    </AppShellInspector>
  );
}

function FieldRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="break-words font-mono">{value}</dd>
    </>
  );
}
