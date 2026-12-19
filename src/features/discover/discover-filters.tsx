import { SearchIcon } from "lucide-react";
import type { Ref } from "react";
import { Shortcut } from "@/components/shortcut";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  type DiscoverFilter,
  type DiscoverSort,
  KIND_LABELS,
  MODEL_KINDS,
} from "@/domain/discover";
import { DISCOVER_KEYS } from "@/domain/discover-keys";

/** The toolbar's search field; "/" focuses it from anywhere on the page. */
export function SearchField({
  value,
  onChange,
  ref,
}: {
  value: string;
  onChange: (value: string) => void;
  ref: Ref<HTMLInputElement>;
}) {
  return (
    <label className="flex h-7 w-[210px] shrink-0 items-center gap-1.5 rounded-md border border-line-strong bg-background pr-1 pl-2 focus-within:border-primary focus-within:ring-3 focus-within:ring-accent-soft">
      <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
      <input
        ref={ref}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Search Hugging Face"
        aria-label="Search Hugging Face"
        aria-keyshortcuts="/"
        className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
      />
      <Shortcut keys={DISCOVER_KEYS.search} />
    </label>
  );
}

const SEGMENTS: { value: DiscoverFilter; label: string }[] = [
  { value: "all", label: "All" },
  ...MODEL_KINDS.map((kind) => ({
    value: kind as DiscoverFilter,
    label: KIND_LABELS[kind],
  })),
  { value: "fits", label: "Fits my GPU" },
];

/** The kind filters as a segmented control; one is always on. */
export function KindSegments({
  value,
  onChange,
}: {
  value: DiscoverFilter;
  onChange: (value: DiscoverFilter) => void;
}) {
  return (
    <ToggleGroup
      aria-label="Filter"
      spacing={0.5}
      className="h-7 shrink-0 rounded-md border border-line-strong p-0.5"
      value={[value]}
      onValueChange={(values) => {
        const next = SEGMENTS.find((segment) => segment.value === values[0]);
        // Pressing the active segment would clear it; keep it on instead.
        if (next) onChange(next.value);
      }}
    >
      {SEGMENTS.map((segment) => (
        <ToggleGroupItem
          key={segment.value}
          value={segment.value}
          className="h-6 min-w-0 rounded-[4px] px-2 font-medium text-foreground-2 text-xs aria-pressed:bg-rail aria-pressed:text-foreground"
        >
          {segment.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

const SORTS: { value: DiscoverSort; label: string }[] = [
  { value: "fit", label: "Best for my PC" },
  { value: "downloads", label: "Most downloaded" },
  { value: "newest", label: "Newest" },
];

function isSort(value: unknown): value is DiscoverSort {
  return SORTS.some((sort) => sort.value === value);
}

/** Sort order, as a shadcn select. */
export function SortSelect({
  value,
  onChange,
}: {
  value: DiscoverSort;
  onChange: (value: DiscoverSort) => void;
}) {
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        if (isSort(next)) onChange(next);
      }}
    >
      <SelectTrigger
        size="sm"
        aria-label="Sort"
        className="h-7 gap-2 rounded-md border-line-strong bg-background px-2.5 font-medium text-[12.5px]"
      >
        <span className="font-normal text-muted-foreground">Sort</span>
        <SelectValue>
          {(current: string) =>
            SORTS.find((sort) => sort.value === current)?.label
          }
        </SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="start">
        {SORTS.map((sort) => (
          <SelectItem key={sort.value} value={sort.value}>
            {sort.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
