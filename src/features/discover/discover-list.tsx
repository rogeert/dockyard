import { type KeyboardEvent, useRef } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/domain/bytes";
import { type DiscoverItem, FIT_LABELS, repoAuthor } from "@/domain/discover";

export type DiscoverRowData = DiscoverItem & { note: string };

/** Skeleton rows while a list loads. */
export function DiscoverListSkeleton() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Loading models</span>
      {["a", "b", "c", "d", "e", "f"].map((key) => (
        <div key={key} className="flex flex-col gap-2 px-2 py-3">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-3 w-2/5" />
        </div>
      ))}
    </div>
  );
}

/**
 * The model list as a listbox: Up and Down move through it and pick, Home and
 * End jump. Only one row is in the Tab order.
 */
export function DiscoverListbox({
  rows,
  selected,
  onPick,
}: {
  rows: DiscoverRowData[];
  selected: string | null;
  onPick: (repo: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Without a picked row, the first one is the way in with Tab.
  const tabStop = rows.some((row) => row.repo === selected)
    ? selected
    : rows[0]?.repo;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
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
      className="flex flex-col gap-0.5"
    >
      {rows.map((row) => (
        <DiscoverRow
          key={row.repo}
          row={row}
          selected={row.repo === selected}
          tabStop={row.repo === tabStop}
          onPick={onPick}
        />
      ))}
    </div>
  );
}

function DiscoverRow({
  row,
  selected,
  tabStop,
  onPick,
}: {
  row: DiscoverRowData;
  selected: boolean;
  tabStop: boolean;
  onPick: (repo: string) => void;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      tabIndex={tabStop ? 0 : -1}
      data-repo={row.repo}
      onClick={() => onPick(row.repo)}
      className="flex w-full flex-col rounded-lg px-2 py-2 text-left outline-none transition-colors [contain-intrinsic-size:auto_54px] [content-visibility:auto] hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-selected:bg-accent"
    >
      <span className="flex w-full items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate font-medium">{row.name}</span>
        {row.size !== null ? (
          <span className="text-[13px] text-muted-foreground tabular-nums">
            {formatBytes(row.size)}
          </span>
        ) : null}
      </span>
      <span className="flex w-full items-baseline gap-2 text-muted-foreground text-xs">
        <span className="min-w-0 flex-1 truncate">
          {[repoAuthor(row.repo), row.note].filter(Boolean).join(", ")}
        </span>
        {row.fit ? <span>{FIT_LABELS[row.fit]}</span> : null}
      </span>
    </button>
  );
}
