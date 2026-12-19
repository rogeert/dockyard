import { CompassIcon, SearchIcon } from "lucide-react";
import { useEffect } from "react";
import { ServeModeSwitch, useServeMode } from "@/components/server-controls";
import { Shortcut } from "@/components/shortcut";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatBytes } from "@/domain/bytes";
import { libraryHint } from "@/domain/library";
import { isModelSort, SORT_LABELS, SORTS, totalSize } from "@/domain/models";
import { SHORTCUTS } from "@/domain/shortcuts";
import { AppShellToolbar } from "@/features/shell/app-shell";
import { isMac } from "@/lib/platform";
import { useLayout } from "@/state/layout";
import { FILTERS, type LibraryFilter, useLibrary } from "./library";

const FILTER_LABELS: Record<LibraryFilter, string> = {
  all: "All",
  loaded: "Loaded",
};

/** Title, size on disk, and the controls that shape the grid below. */
export function LibraryHeader() {
  const { scan, query, setQuery, sort, setSort, filter, setFilter, searchRef } =
    useLibrary();
  const mode = useServeMode();
  const count = scan.models.length;

  // Ctrl or Cmd F jumps to the filter while the Library is on screen.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = isMac ? event.metaKey : event.ctrlKey;
      if (mod && !event.shiftKey && !event.altKey && event.key === "f") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [searchRef]);

  return (
    <header className="flex shrink-0 flex-col gap-3 pb-1">
      <AppShellToolbar
        title="Library"
        note={`${count} ${count === 1 ? "model" : "models"}, ${formatBytes(totalSize(scan.models))} on disk`}
      >
        <ServeModeSwitch />
        <Button
          variant="outline"
          onClick={() => useLayout.getState().showSection("discover")}
          aria-keyshortcuts={isMac ? "Meta+2" : "Control+2"}
        >
          <CompassIcon />
          Find models
          <Shortcut keys={SHORTCUTS.discover} />
        </Button>
      </AppShellToolbar>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6">
        <p className="min-w-0 flex-1 basis-72 text-muted-foreground">
          {libraryHint(mode)}
        </p>
        {count > 0 ? (
          <div className="flex items-center gap-2">
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-[14px] -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter models"
                aria-label="Filter models"
                aria-keyshortcuts={isMac ? "Meta+F" : "Control+F"}
                className="h-8 w-52 pr-14 pl-8"
              />
              <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2">
                <Shortcut keys={["Mod", "F"]} />
              </span>
            </div>
            <ToggleGroup
              aria-label="Show"
              spacing={0}
              value={[filter]}
              onValueChange={(values) => {
                const next = FILTERS.find((value) => value === values[0]);
                if (next) setFilter(next);
              }}
              className="rounded-lg bg-rail p-0.5"
            >
              {FILTERS.map((value) => (
                <ToggleGroupItem
                  key={value}
                  value={value}
                  className="h-7 rounded-md px-3 aria-pressed:bg-card aria-pressed:font-semibold aria-pressed:shadow-none aria-pressed:ring-1 aria-pressed:ring-line-strong"
                >
                  {FILTER_LABELS[value]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Select
              value={sort}
              items={SORT_LABELS}
              onValueChange={(value) => {
                if (isModelSort(value)) setSort(value);
              }}
            >
              <SelectTrigger aria-label="Sort" className="h-8">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORTS.map((value) => (
                  <SelectItem key={value} value={value}>
                    {SORT_LABELS[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
      </div>
    </header>
  );
}
