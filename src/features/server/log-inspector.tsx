import { useMutation } from "@tanstack/react-query";
import { SearchIcon } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { AppError } from "@/domain/app-error";
import {
  buildTimeline,
  countByLevel,
  filterLogs,
  formatLogTime,
  formatSpan,
  highlight,
  isFiltered,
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
import { exportServerLog } from "@/lib/tauri/server";
import { cn } from "@/lib/utils";
import { useLayout } from "@/state/layout";
import { CopyAction } from "./copy-action";
import { useParsedLogs } from "./use-parsed-logs";

/** Lines drawn at once; the rest stay in memory, reachable by filtering. */
const SHOWN = 500;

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
 * output. The caller arranges the search, chips, timeline, lines, detail and
 * footer inside it.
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

  const filtered = useMemo(() => filterLogs(all, deferred), [all, deferred]);
  const counts = useMemo(() => countByLevel(all, deferred), [all, deferred]);
  const sources = useMemo(() => listSources(all), [all]);
  const timeline = useMemo(() => buildTimeline(filtered), [filtered]);
  const selected = useMemo(
    () => all.find((line) => line.seq === selectedSeq) ?? null,
    [all, selectedSeq],
  );
  const shown = useMemo(
    () => windowLines(filtered, SHOWN, follow ? null : selectedSeq),
    [filtered, follow, selectedSeq],
  );

  const value: InspectorContextValue = {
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
      <div className={cn("flex min-h-0 flex-col gap-3", className)}>
        {children}
      </div>
    </InspectorContext>
  );
}

/** Search box with the number of matching lines. */
export function LogInspectorSearch() {
  const { filter, setQuery, filtered, all } = useInspector();
  const searching = filter.query.trim() !== "";
  return (
    <div className="relative flex w-80 max-w-full items-center">
      <SearchIcon
        aria-hidden="true"
        className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground"
      />
      <Input
        type="search"
        value={filter.query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search messages and models"
        aria-label="Search logs"
        className="h-8 pr-28 pl-8"
      />
      {searching ? (
        <span
          aria-live="polite"
          className="pointer-events-none absolute right-2.5 text-muted-foreground text-xs tabular-nums"
        >
          {filtered.length.toLocaleString("en")} of{" "}
          {all.length.toLocaleString("en")}
        </span>
      ) : null}
    </div>
  );
}

const chipClass =
  "h-[26px] rounded-full px-2.5 text-xs aria-pressed:bg-accent-soft aria-pressed:text-accent-text";

const LEVEL_CHIPS: { value: LevelFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "info", label: "Info" },
  { value: "warn", label: "Warnings" },
  { value: "error", label: "Errors" },
];

function isLevelFilter(value: unknown): value is LevelFilter {
  return LEVEL_CHIPS.some((chip) => chip.value === value);
}

/** Level chips with how many lines each holds. */
export function LogInspectorLevels() {
  const { filter, setLevel, counts } = useInspector();
  return (
    <ToggleGroup
      aria-label="Level"
      variant="outline"
      size="sm"
      spacing={1}
      value={[filter.level]}
      onValueChange={(values) => {
        // Pressing the chosen chip again would clear it: go back to All.
        const next = values[0];
        setLevel(isLevelFilter(next) ? next : "all");
      }}
    >
      {LEVEL_CHIPS.map((chip) => (
        <ToggleGroupItem
          key={chip.value}
          value={chip.value}
          className={chipClass}
        >
          {chip.label}
          <span className="ml-1 text-muted-foreground tabular-nums">
            {counts[chip.value].toLocaleString("en")}
          </span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** Source chips: the server, each model, requests and Dockyard. */
export function LogInspectorSources() {
  const { filter, setSource, sources } = useInspector();
  const chips: SourceChip[] = [
    { key: "all", label: "All sources" },
    ...sources,
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-muted-foreground text-xs">Source</span>
      <ToggleGroup
        aria-label="Source"
        variant="outline"
        size="sm"
        spacing={1}
        className="flex-wrap"
        value={[filter.source]}
        onValueChange={(values) => setSource(values[0] ?? "all")}
      >
        {chips.map((chip) => (
          <ToggleGroupItem
            key={chip.key}
            value={chip.key}
            className={chipClass}
          >
            {chip.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

const BAR_TONES: Record<LogLevel, string> = {
  info: "bg-primary/40",
  warn: "bg-warning",
  error: "bg-destructive",
};

function bucketTitle(bucket: TimelineBucket): string {
  const worst =
    bucket.worst === "info" ? "" : `, worst: ${LEVEL_LABELS[bucket.worst]}`;
  return `${formatLogTime(bucket.startMs)}, ${bucket.count} ${bucket.count === 1 ? "event" : "events"}${worst}`;
}

/** Events over the run in about 20 bars; a click selects the bar's first notable line. */
export function LogInspectorTimeline() {
  const { timeline, select } = useInspector();
  const peak = Math.max(1, ...timeline.map((bucket) => bucket.count));
  const first = timeline[0];
  const last = timeline.at(-1);
  return (
    <section
      aria-label="Events over time"
      className="flex shrink-0 flex-col gap-1.5 rounded-[10px] border bg-background px-3.5 pt-2.5 pb-2"
    >
      <div className="flex items-center gap-3 text-muted-foreground text-xs">
        <span className="flex-1 font-semibold text-foreground">
          {first
            ? `Events per ${formatSpan(first.endMs - first.startMs)}`
            : "Events"}
        </span>
        {(["info", "warn", "error"] as const).map((level) => (
          <span key={level} className="inline-flex items-center gap-1.5">
            <span className={cn("size-2 rounded-[2px]", BAR_TONES[level])} />
            {LEVEL_LABELS[level]}
          </span>
        ))}
      </div>
      {timeline.length === 0 ? (
        <p className="py-3 text-muted-foreground text-xs">
          Events appear here once the server prints something.
        </p>
      ) : (
        <>
          <div className="flex h-10 items-end gap-[3px]">
            {timeline.map((bucket) => (
              <button
                key={bucket.startMs}
                type="button"
                title={bucketTitle(bucket)}
                aria-label={bucketTitle(bucket)}
                disabled={bucket.firstNotableSeq === null}
                onClick={() => select(bucket.firstNotableSeq)}
                className="group flex h-full min-w-0 flex-1 items-end rounded-[3px] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
              >
                <span
                  className={cn(
                    "w-full rounded-[2px] group-enabled:group-hover:opacity-80",
                    bucket.count === 0
                      ? "h-0.5 bg-border"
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
          <div className="flex justify-between font-mono text-[10px] text-muted-foreground tabular-nums">
            <span>{first ? formatLogTime(first.startMs) : ""}</span>
            <span>{last ? formatLogTime(last.endMs) : ""}</span>
          </div>
        </>
      )}
    </section>
  );
}

const LEVEL_PILLS: Record<LogLevel, string> = {
  info: "bg-muted text-muted-foreground",
  warn: "bg-warning-soft text-warning",
  error: "bg-destructive-soft text-destructive",
};

const LEVEL_SHORT: Record<LogLevel, string> = {
  info: "Info",
  warn: "Warn",
  error: "Error",
};

function LevelPill({ level }: { level: LogLevel }) {
  return (
    <span
      className={cn(
        "inline-flex h-[18px] w-[46px] items-center justify-center rounded-full font-sans font-medium text-[11px]",
        LEVEL_PILLS[level],
      )}
    >
      {LEVEL_SHORT[level]}
    </span>
  );
}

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
      className={cn(
        "min-h-40 min-w-0 flex-1 overflow-auto rounded-[10px] border bg-background font-mono text-[11.5px] leading-[1.6] outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        className,
      )}
    >
      {shown.length === 0 ? (
        <p className="p-4 font-sans text-muted-foreground text-sm">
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
              "flex cursor-default items-start gap-2.5 border-border/60 border-b px-3 py-0.5 last:border-b-0 hover:bg-pane aria-selected:bg-accent-soft",
              wrap ? "" : "h-6 items-center",
            )}
          >
            <span className="w-[60px] shrink-0 text-muted-foreground tabular-nums">
              {formatLogTime(line.atMs)}
            </span>
            <LevelPill level={line.level} />
            <span className="w-24 shrink-0 truncate text-muted-foreground">
              {line.sourceLabel}
            </span>
            <span
              className={cn(
                "min-w-0 flex-1",
                wrap ? "whitespace-pre-wrap break-words" : "truncate",
                line.level === "error" && "text-destructive",
              )}
            >
              <Marked text={line.message} query={filter.query} />
            </span>
          </div>
        ))
      )}
    </div>
  );
}

/** The selected line in full: fields, advice and ways to copy it. */
export function LogInspectorDetail({ className }: { className?: string }) {
  const { selected, showAround } = useInspector();
  return (
    <aside
      aria-label="Selected line"
      className={cn(
        "flex w-[280px] shrink-0 flex-col overflow-auto rounded-[10px] border bg-background",
        className,
      )}
    >
      {selected ? (
        <>
          <div className="flex flex-col gap-2 border-b px-3.5 py-3">
            <div className="flex items-center gap-2 text-muted-foreground text-xs">
              <LevelPill level={selected.level} />
              <span className="font-mono">
                {formatLogTime(selected.atMs)} · {selected.sourceLabel}
              </span>
            </div>
            <p className="break-words font-mono text-xs leading-relaxed">
              {selected.message}
            </p>
          </div>
          {selected.fields.length > 0 ? (
            <dl className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-x-2.5 gap-y-1.5 px-3.5 py-2.5 text-xs">
              {selected.fields.map((field) => (
                <FieldRow
                  key={`${field.label}:${field.value}`}
                  label={field.label}
                  value={field.value}
                />
              ))}
            </dl>
          ) : null}
          {selected.hint ? (
            <div className="mx-3.5 mb-1 rounded-md border bg-pane p-2.5 text-xs leading-relaxed">
              <strong className="font-semibold">What to do. </strong>
              {selected.hint}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-1.5 px-3.5 py-3">
            <CopyAction size="xs" getText={() => selected.raw}>
              Copy line
            </CopyAction>
            <CopyAction size="xs" getText={() => logLineJson(selected)}>
              Copy as JSON
            </CopyAction>
            <Button variant="outline" size="xs" onClick={showAround}>
              Show lines around it
            </Button>
          </div>
        </>
      ) : (
        <p className="p-3.5 text-muted-foreground text-sm">
          Pick a line, or a bar in the timeline, to see it in full.
        </p>
      )}
    </aside>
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

/** Follow and wrap switches, the line count and the export. */
export function LogInspectorFooter() {
  const { follow, setFollow, wrap, setWrap, shown, filtered } = useInspector();
  const followId = useId();
  const wrapId = useId();
  const exported = useMutation<string | null, AppError>({
    mutationFn: exportServerLog,
  });
  const note = exported.error
    ? exported.error.message
    : exported.data
      ? `Saved to ${exported.data}`
      : exported.isSuccess
        ? "Export cancelled."
        : null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      <span className="inline-flex items-center gap-2">
        <Switch id={followId} checked={follow} onCheckedChange={setFollow} />
        <label htmlFor={followId}>Follow new lines</label>
      </span>
      <span className="inline-flex items-center gap-2">
        <Switch id={wrapId} checked={wrap} onCheckedChange={setWrap} />
        <label htmlFor={wrapId}>Wrap long lines</label>
      </span>
      <span className="flex-1" />
      {note ? (
        <span
          role={exported.error ? "alert" : "status"}
          className={cn(
            "max-w-96 truncate text-xs",
            exported.error ? "text-destructive" : "text-muted-foreground",
          )}
          title={note}
        >
          {note}
        </span>
      ) : null}
      <span className="text-muted-foreground text-xs tabular-nums">
        Showing {shown.length.toLocaleString("en")} of{" "}
        {filtered.length.toLocaleString("en")}
      </span>
      <Button
        variant="outline"
        size="lg"
        disabled={exported.isPending}
        onClick={() => exported.mutate()}
      >
        {exported.isPending ? "Exporting…" : "Export .log"}
      </Button>
    </div>
  );
}
