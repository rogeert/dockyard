import { CheckIcon, DownloadIcon } from "lucide-react";
import { type KeyboardEvent, useRef } from "react";
import { Button } from "@/components/ui/button";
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
import { CompareToggle } from "./compare-toggle";
import { FitPill } from "./fit-pill";
import { ModelCover } from "./model-cover";

export type DiscoverRowData = DiscoverItem & {
  note: string;
  noteTone: "muted" | "success" | "accent";
  licence: string | null;
  gated: boolean;
  /** Files of the suggested size, once the repository's files are known. */
  getFiles: string[] | null;
};

/** Placeholder cards while a list loads. */
export function DiscoverListSkeleton() {
  return (
    <div aria-busy="true" className="grid grid-cols-2 gap-2.5">
      <span className="sr-only">Loading models</span>
      {["a", "b", "c", "d", "e", "f"].map((key) => (
        <div key={key} className="flex gap-3 rounded-xl border bg-card p-3">
          <Skeleton className="size-[58px] rounded-[9px]" />
          <div className="flex flex-1 flex-col gap-2 pt-1">
            <Skeleton className="h-3.5 w-3/5" />
            <Skeleton className="h-3 w-2/5" />
            <Skeleton className="h-3 w-3/4" />
          </div>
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
  onGet,
}: {
  rows: DiscoverRowData[];
  selected: string | null;
  onPick: (repo: string) => void;
  onToggleCompare: (row: DiscoverRowData) => void;
  onGet: (row: DiscoverRowData) => void;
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
    const keys = [
      "ArrowDown",
      "ArrowUp",
      "ArrowRight",
      "ArrowLeft",
      "Home",
      "End",
    ];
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
              Math.max(
                0,
                current +
                  (event.key === "ArrowDown" || event.key === "ArrowRight"
                    ? 1
                    : -1),
              ),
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
      className="grid grid-cols-2 gap-2.5"
    >
      {rows.map((row) => (
        <DiscoverRow
          key={row.repo}
          row={row}
          selected={row.repo === selected}
          onPick={onPick}
          onGet={onGet}
        />
      ))}
    </div>
  );
}

function metaOf(row: DiscoverRowData): string {
  return [
    repoAuthor(row.repo),
    row.parameters ? formatParameters(row.parameters).replace(" ", "") : null,
    row.context ? `${formatContext(row.context)} context` : null,
  ]
    .filter(Boolean)
    .join(", ");
}

function factsOf(row: DiscoverRowData): string {
  return [
    row.downloads !== null ? `${formatCount(row.downloads)} downloads` : null,
    row.likes !== null ? `${formatCount(row.likes)} likes` : null,
    row.licence,
  ]
    .filter(Boolean)
    .join(", ");
}

/** What the card offers on the right: its state, Get, or a way to pick a size. */
function CardAction({
  row,
  onPick,
  onGet,
}: {
  row: DiscoverRowData;
  onPick: (repo: string) => void;
  onGet: (row: DiscoverRowData) => void;
}) {
  if (row.noteTone === "accent") {
    return <span className="text-accent-text text-xs">{row.note}</span>;
  }
  if (row.noteTone === "success") {
    return (
      <span className="flex items-center gap-1.5 text-success text-xs">
        <CheckIcon className="size-3.5" aria-hidden="true" />
        {row.note}
      </span>
    );
  }
  if (row.gated) {
    return <span className="text-muted-foreground text-xs">Gated</span>;
  }
  if (row.getFiles && row.size !== null && row.fit !== "none") {
    return (
      <Button
        variant="outline"
        size="sm"
        className="h-7 border-line-strong text-xs"
        onClick={() => onGet(row)}
      >
        <DownloadIcon />
        Get
        <span className="font-medium text-muted-foreground">
          {formatBytes(row.size)}
        </span>
      </Button>
    );
  }
  return (
    <Button
      variant="link"
      size="sm"
      className="h-7 px-0 text-accent-text text-xs"
      onClick={() => onPick(row.repo)}
    >
      Choose size
    </Button>
  );
}

function DiscoverRow({
  row,
  selected,
  onPick,
  onGet,
}: {
  row: DiscoverRowData;
  selected: boolean;
  onPick: (repo: string) => void;
  onGet: (row: DiscoverRowData) => void;
}) {
  const facts = factsOf(row);
  return (
    <div
      data-selected={selected}
      className="flex flex-col rounded-xl border bg-card [contain-intrinsic-size:auto_150px] [content-visibility:auto] data-[selected=true]:border-primary data-[selected=true]:bg-accent-soft"
    >
      {/* The option holds text only: a checkbox or button cannot sit inside it. */}
      <button
        type="button"
        role="option"
        aria-selected={selected}
        tabIndex={selected ? 0 : -1}
        data-repo={row.repo}
        onClick={() => onPick(row.repo)}
        className="flex gap-3 rounded-t-xl px-3 pt-3 pb-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <ModelCover repo={row.repo} className="size-[58px]" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate font-semibold text-[13.5px]">
              {row.name}
            </span>
            <span className="shrink-0 text-muted-foreground text-xs">
              {KIND_LABELS[row.kind]}
            </span>
          </span>
          <span className="truncate text-muted-foreground text-xs">
            {metaOf(row)}
          </span>
          <span className="mt-1 flex items-center gap-2 text-xs">
            {row.fit ? (
              <FitPill fit={row.fit} />
            ) : (
              <span className="text-muted-foreground">Sizes unknown</span>
            )}
            {row.size !== null ? (
              <span className="font-mono text-muted-foreground">
                {row.quant} {formatBytes(row.size)}
              </span>
            ) : null}
          </span>
          {facts ? (
            <span className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
              {facts}
            </span>
          ) : null}
        </span>
      </button>
      <div className="flex items-center justify-between gap-2 py-1.5 pr-3 pb-3 pl-[82px]">
        <CompareToggle repo={row.repo} name={row.name} tabIndex={-1} />
        <CardAction row={row} onPick={onPick} onGet={onGet} />
      </div>
    </div>
  );
}
