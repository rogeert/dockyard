import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  type DiscoverFilter,
  type DiscoverSort,
  KIND_LABELS,
  MODEL_KINDS,
} from "@/domain/discover";

const CHIPS: { value: DiscoverFilter; label: string }[] = [
  { value: "fits", label: "Fits my GPU" },
  ...MODEL_KINDS.map((kind) => ({
    value: kind as DiscoverFilter,
    label: KIND_LABELS[kind],
  })),
];

/** Filter chips; pressing the active chip clears the filter. */
export function FilterChips({
  value,
  onChange,
}: {
  value: DiscoverFilter;
  onChange: (value: DiscoverFilter) => void;
}) {
  return (
    <ToggleGroup
      aria-label="Filter"
      spacing={1.5}
      className="flex-wrap"
      value={value === "all" ? [] : [value]}
      onValueChange={(values) => {
        const next = CHIPS.find((chip) => chip.value === values[0]);
        onChange(next?.value ?? "all");
      }}
    >
      {CHIPS.map((chip) => (
        <ToggleGroupItem
          key={chip.value}
          value={chip.value}
          className="h-[26px] min-w-0 rounded-full border px-2.5 text-xs aria-pressed:border-primary aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
        >
          {chip.label}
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

/** Segmented sort control; one option is always on. */
export function SortControl({
  value,
  onChange,
}: {
  value: DiscoverSort;
  onChange: (value: DiscoverSort) => void;
}) {
  return (
    <ToggleGroup
      aria-label="Sort"
      variant="outline"
      spacing={0}
      className="w-full"
      value={[value]}
      onValueChange={(values) => {
        const next = SORTS.find((sort) => sort.value === values[0]);
        if (next) onChange(next.value);
      }}
    >
      {SORTS.map((sort) => (
        <ToggleGroupItem
          key={sort.value}
          value={sort.value}
          className="h-[26px] flex-1 px-1.5 text-[11.5px] aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
        >
          {sort.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
