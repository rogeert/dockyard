import { type KeyboardEvent, useRef } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/domain/bytes";
import {
  type DiscoverItem,
  formatContext,
  formatCount,
  formatParameters,
  KIND_LABELS,
  repoAuthor,
} from "@/domain/discover";
import { cn } from "@/lib/utils";
import { CompareToggle } from "./compare-toggle";
import { FitPill } from "./fit-pill";

export type DiscoverRowData = DiscoverItem & {
  note: string;
  noteTone: "muted" | "success" | "accent";
};

const NOTE_TONE: Record<DiscoverRowData["noteTone"], string> = {
  muted: "text-muted-foreground",
  success: "text-success",
  accent: "text-accent-text",
};

/** Skeleton rows while a list loads. */
export function DiscoverListSkeleton() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Loading models</span>
      {["a", "b", "c", "d", "e", "f"].map((key) => (
        <div
          key={key}
          className="flex h-14 flex-col justify-center gap-2 border-b px-4 pl-11"
        >
          <Skeleton className="h-3.5 w-3/5" />
          <Skeleton className="h-2.5 w-2/5" />
        </div>
      ))}
    </div>
  );
}

/**
 * The model list as a listbox: Up and Down move through it and pick, Home and
 * End jump. Only the picked row is in the Tab order.
 */
export function DiscoverListbox({
  rows,
  selected,
  onPick,
  onToggleCompare,
}: {
  rows: DiscoverRowData[];
  selected: string | null;
  onPick: (repo: string) => void;
  onToggleCompare: (row: DiscoverRowData) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // "c" ticks the focused model for comparison.
    if (event.key.toLowerCase() === "c" && !event.ctrlKey && !event.metaKey) {
      const repo = document.activeElement?.getAttribute("data-repo");
      const row = rows.find((r) => r.repo === repo);
      if (row) {
        event.preventDefault();
        onToggleCompare(row);
      }
      return;
    }
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;
    const options = Array.from(
      ref.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [],
    );
    const active = document.activeElement;
    const current =
      active instanceof HTMLElement ? options.indexOf(active) : -1;
    const last = options.length - 1;
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? last
          : Math.min(
              last,
              Math.max(0, current + (event.key === "ArrowDown" ? 1 : -1)),
            );
    const target = options[next];
    const repo = target?.dataset.repo;
    if (!target || !repo) return;
    event.preventDefault();
    target.focus();
    onPick(repo);
  };

  return (
    <div
      ref={ref}
      role="listbox"
      aria-label="Models"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="flex flex-col"
    >
      {rows.map((row) => (
        <DiscoverRow
          key={row.repo}
          row={row}
          selected={row.repo === selected}
          onPick={onPick}
        />
      ))}
    </div>
  );
}

function metaOf(row: DiscoverRowData): string {
  return [
    repoAuthor(row.repo),
    row.parameters ? formatParameters(row.parameters) : null,
    row.context ? `${formatContext(row.context)} ctx` : null,
    KIND_LABELS[row.kind],
  ]
    .filter(Boolean)
    .join(" · ");
}

function DiscoverRow({
  row,
  selected,
  onPick,
}: {
  row: DiscoverRowData;
  selected: boolean;
  onPick: (repo: string) => void;
}) {
  return (
    <div className="relative border-b [contain-intrinsic-size:auto_56px] [content-visibility:auto]">
      <button
        type="button"
        role="option"
        aria-selected={selected}
        tabIndex={selected ? 0 : -1}
        data-repo={row.repo}
        onClick={() => onPick(row.repo)}
        className="flex h-14 w-full items-center gap-3 pr-4 pl-11 text-left outline-none hover:bg-pane focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-selected:bg-accent-soft aria-selected:shadow-[inset_2px_0_0_var(--primary)]"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-semibold">{row.name}</span>
          <span
            className={cn(
              "truncate text-xs",
              row.noteTone === "muted"
                ? "text-muted-foreground"
                : NOTE_TONE[row.noteTone],
            )}
          >
            {row.noteTone === "muted" ? metaOf(row) : row.note}
          </span>
        </span>
        <span className="flex w-20 shrink-0 flex-col items-end">
          {row.size !== null ? (
            <>
              <span className="font-mono text-xs tabular-nums">
                {formatBytes(row.size)}
              </span>
              <span className="font-mono text-muted-foreground text-xs">
                {row.quant}
              </span>
            </>
          ) : (
            <span className="text-muted-foreground text-xs">Sizes unknown</span>
          )}
        </span>
        <span className="flex w-[84px] shrink-0 justify-center">
          {row.fit ? <FitPill fit={row.fit} className="w-full" /> : null}
        </span>
        <span className="flex w-14 shrink-0 flex-col items-end text-muted-foreground text-xs tabular-nums">
          <span>
            {row.downloads !== null ? formatCount(row.downloads) : "—"}
          </span>
          <span>
            {row.likes !== null ? `${formatCount(row.likes)} likes` : ""}
          </span>
        </span>
      </button>
      {/* Outside the option: a checkbox cannot sit inside a button. The "c" key
        does the same from the list. */}
      <span className="absolute top-1/2 left-4 -translate-y-1/2">
        <CompareToggle repo={row.repo} name={row.name} tabIndex={-1} />
      </span>
    </div>
  );
}
