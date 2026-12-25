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

const TAGS: { value: DiscoverFilter; label: string }[] = [
  { value: "fits", label: "Fits my GPU" },
  ...MODEL_KINDS.map((kind) => ({
    value: kind as DiscoverFilter,
    label: KIND_LABELS[kind],
  })),
];

/** Filter tags; pressing the active one clears the filter. */
export function FilterTags({
  value,
  onChange,
}: {
  value: DiscoverFilter;
  onChange: (value: DiscoverFilter) => void;
}) {
  return (
    <ToggleGroup
      aria-label="Filter"
      variant="outline"
      size="sm"
      spacing={1}
      className="flex-wrap"
      value={value === "all" ? [] : [value]}
      onValueChange={(values) => {
        const next = TAGS.find((tag) => tag.value === values[0]);
        onChange(next?.value ?? "all");
      }}
    >
      {TAGS.map((tag) => (
        <ToggleGroupItem
          key={tag.value}
          value={tag.value}
          className="font-normal"
        >
          {tag.label}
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

const SORT_ITEMS = Object.fromEntries(SORTS.map((s) => [s.value, s.label]));

export function SortMenu({
  value,
  onChange,
}: {
  value: DiscoverSort;
  onChange: (value: DiscoverSort) => void;
}) {
  return (
    <Select
      value={value}
      items={SORT_ITEMS}
      onValueChange={(picked) => {
        const next = SORTS.find((sort) => sort.value === picked);
        if (next) onChange(next.value);
      }}
    >
      <SelectTrigger size="sm" aria-label="Sort">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {SORTS.map((sort) => (
          <SelectItem key={sort.value} value={sort.value}>
            {sort.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export type DiscoverView = "search" | "browse";

const VIEWS: { value: DiscoverView; label: string }[] = [
  { value: "search", label: "Search" },
  { value: "browse", label: "Browse" },
];

/** Search shows one model's details; Browse shows picks for this PC. */
export function ViewSwitch({
  value,
  onChange,
}: {
  value: DiscoverView;
  onChange: (value: DiscoverView) => void;
}) {
  return (
    <ToggleGroup
      aria-label="View"
      variant="outline"
      spacing={0}
      value={[value]}
      onValueChange={(values) => {
        const next = VIEWS.find((view) => view.value === values[0]);
        if (next) onChange(next.value);
      }}
    >
      {VIEWS.map((view) => (
        <ToggleGroupItem key={view.value} value={view.value}>
          {view.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
