import { type KeyboardEvent, useRef } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/domain/bytes";
import { type DiscoverItem, FIT_LABELS, repoAuthor } from "@/domain/discover";
import { cn } from "@/lib/utils";
import { CompareToggle } from "./compare-toggle";

export type DiscoverRowData = DiscoverItem & {
  note: string;
  noteTone: "muted" | "success" | "accent";
};

const DOT: Record<NonNullable<DiscoverItem["fit"]>, string> = {
  gpu: "bg-success",
  split: "bg-warning",
  ram: "bg-warning",
  none: "bg-destructive",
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
        <div key={key} className="flex flex-col gap-2 border-b px-4 py-3.5">
          <Skeleton className="h-4 w-3/4" />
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
    <div className="relative border-b [contain-intrinsic-size:auto_58px] [content-visibility:auto]">
      <button
        type="button"
        role="option"
        aria-selected={selected}
        tabIndex={selected ? 0 : -1}
        data-repo={row.repo}
        onClick={() => onPick(row.repo)}
        className="flex w-full flex-col gap-1 py-[11px] pr-11 pl-4 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-selected:bg-accent-soft"
      >
        <span className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={cn(
              "size-[7px] shrink-0 rounded-full",
              row.fit ? DOT[row.fit] : "border border-line-strong",
            )}
          />
          <span className="min-w-0 flex-1 truncate font-semibold">
            {row.name}
          </span>
          {row.size !== null ? (
            <span className="text-muted-foreground tabular-nums">
              {formatBytes(row.size)}
            </span>
          ) : null}
          {row.fit ? (
            <span className="sr-only">{FIT_LABELS[row.fit]}</span>
          ) : null}
        </span>
        <span className="flex min-w-0 gap-2 pl-[15px] text-xs">
          <span className="max-w-[45%] shrink-0 truncate font-mono text-muted-foreground">
            {repoAuthor(row.repo)}
          </span>
          <span className={cn("truncate", NOTE_TONE[row.noteTone])}>
            {row.note}
          </span>
        </span>
      </button>
      {/* Outside the option: a checkbox cannot sit inside a button. The "c" key
        does the same from the list. */}
      <span className="absolute top-[11px] right-3">
        <CompareToggle repo={row.repo} name={row.name} tabIndex={-1} />
      </span>
    </div>
  );
}
