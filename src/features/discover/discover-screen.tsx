import { CompassIcon, SearchIcon, WifiOffIcon } from "lucide-react";
import {
  type ReactNode,
  useDeferredValue,
  useEffect,
  useRef,
  useState,
} from "react";
import { Shortcut } from "@/components/shortcut";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { formatBytes } from "@/domain/bytes";
import {
  arrangeItems,
  buildItem,
  type DiscoverFilter,
  type DiscoverSort,
} from "@/domain/discover";
import {
  DISCOVER_KEYS,
  isCompareKey,
  isSearchKey,
} from "@/domain/discover-keys";
import { itemNote } from "@/domain/discover-notes";
import { AppShellPanel, AppShellToolbar } from "@/features/shell/app-shell";
import { isMac } from "@/lib/platform";
import {
  useModelSearch,
  useRecommended,
  useRepoInfos,
} from "@/queries/downloads";
import { useModelScan } from "@/queries/models";
import { useSystemSamples } from "@/queries/system";
import { useDownloads } from "@/state/downloads";
import {
  CompareFitChart,
  ComparePopularityChart,
  CompareQuantChart,
} from "./compare-charts";
import { CompareScores } from "./compare-scores";
import { CompareSpecs } from "./compare-specs";
import { useCompare } from "./compare-store";
import { CompareTray } from "./compare-tray";
import {
  CompareColumns,
  CompareView,
  CompareViewBody,
  CompareViewHeader,
} from "./compare-view";
import { KindSegments, SearchField, SortSelect } from "./discover-filters";
import {
  DiscoverListbox,
  DiscoverListSkeleton,
  type DiscoverRowData,
} from "./discover-list";
import {
  ModelDetail,
  ModelDetailActions,
  ModelDetailHeader,
  ModelDetailNotices,
  ModelDetailStats,
  ModelDetailSummary,
} from "./model-detail";
import { ModelDetailOnPc, ModelDetailProgress } from "./model-detail-aside";
import { ModelDetailFiles, ModelDetailSizes } from "./model-detail-sizes";
import { usePc } from "./use-hardware";

/** Only this many recommended repositories are looked up for fit dots. */
const LOOKUP_LIMIT = 30;

function CenteredState({
  icon,
  title,
  body,
  children,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{body}</EmptyDescription>
      </EmptyHeader>
      {children ? <EmptyContent>{children}</EmptyContent> : null}
    </Empty>
  );
}

export function DiscoverScreen() {
  useSystemSamples();
  const pc = usePc();
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const [filter, setFilter] = useState<DiscoverFilter>("all");
  const [sort, setSort] = useState<DiscoverSort>("fit");
  const [picked, setPicked] = useState<string | null>(null);
  const compareEntries = useCompare((s) => s.entries);
  const comparing = useCompare((s) => s.open);
  const toggleCompare = useCompare((s) => s.toggle);
  const showCompare = useCompare((s) => s.show);
  const hideCompare = useCompare((s) => s.hide);
  const searchRef = useRef<HTMLInputElement>(null);

  const searching = deferred.trim().length >= 2;
  const recommended = useRecommended();
  // "Best for my PC" has no server-side order; search by downloads, then
  // reorder here.
  const search = useModelSearch(
    deferred,
    sort === "newest" ? "newest" : "downloads",
  );
  const scan = useModelScan();
  const downloads = useDownloads((s) => s.downloads);

  const recommendedList = recommended.data ?? [];
  const hits = search.data ?? [];
  // Fit dots need file sizes. For the short recommended list look them up; for
  // search results use only what opening a repo has already cached.
  const lookup = (
    searching ? hits.map((h) => h.repo) : recommendedList.map((r) => r.repo)
  ).slice(0, LOOKUP_LIMIT);
  const infos = useRepoInfos(lookup, !searching);

  const hardware = pc?.hardware ?? null;
  const items = searching
    ? hits.map((hit) =>
        buildItem(
          {
            repo: hit.repo,
            pipeline: hit.pipeline,
            downloads: hit.downloads,
            updated: hit.createdAt,
          },
          infos.get(hit.repo),
          hardware,
        ),
      )
    : recommendedList.map((r) => ({
        ...buildItem(
          { repo: r.repo, pipeline: null, tags: r.tags },
          infos.get(r.repo),
          hardware,
        ),
        name: r.name,
      }));
  const needle = query.trim().toLowerCase();
  const local = searching
    ? items
    : items.filter((item) => {
        const r = recommendedList.find((x) => x.repo === item.repo);
        return `${item.name} ${item.repo} ${r?.tags.join(" ") ?? ""}`
          .toLowerCase()
          .includes(needle);
      });
  const ordered = arrangeItems(local, filter, sort);

  const rows: DiscoverRowData[] = ordered.map((item) => {
    const download = downloads.find((d) => d.repo === item.repo);
    const owned = scan.data?.models.some((m) =>
      m.files.some((f) => f.path.startsWith(`${item.repo}/`)),
    );
    const { text: note, tone: noteTone } = itemNote(
      item,
      download,
      owned === true,
      Date.now(),
    );
    return { ...item, note, noteTone };
  });

  const listError = searching ? search.error : recommended.error;
  const loading = searching ? search.isFetching : recommended.isPending;
  const selected = rows.find((r) => r.repo === picked) ?? rows[0] ?? null;
  const recommendedEntry =
    recommendedList.find((r) => r.repo === selected?.repo) ?? null;

  // "/" jumps to the search field and Ctrl+M flips the compare view.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isCompareKey(event, isMac)) {
        event.preventDefault();
        if (useCompare.getState().open) hideCompare();
        else showCompare();
        return;
      }
      const active = document.activeElement;
      const typing =
        active instanceof HTMLElement &&
        (active.isContentEditable ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName));
      if (isSearchKey(event, typing)) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showCompare, hideCompare]);

  const clearSearch = () => {
    setQuery("");
    setFilter("all");
    setPicked(null);
  };

  let detail: ReactNode;
  if (listError) {
    detail = (
      <CenteredState
        icon={<WifiOffIcon />}
        title="Can't reach Hugging Face"
        body={`${listError.message} Check your connection, then try again.`}
      >
        <Button
          onClick={() => (searching ? search.refetch() : recommended.refetch())}
        >
          Try again
        </Button>
      </CenteredState>
    );
  } else if (selected) {
    detail = (
      <ModelDetail
        key={selected.repo}
        repo={selected.repo}
        title={recommendedEntry?.name ?? selected.name}
        summary={recommendedEntry?.summary ?? null}
        pc={pc}
      >
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-auto">
            <div className="border-b px-5 pt-4 pb-3.5">
              <ModelDetailHeader />
              <ModelDetailStats />
              <ModelDetailSummary />
            </div>
            <ModelDetailNotices />
            <ModelDetailOnPc />
            <ModelDetailProgress />
            <ModelDetailSizes />
            <ModelDetailFiles />
          </div>
          <ModelDetailActions />
        </div>
      </ModelDetail>
    );
  } else if (loading) {
    detail = null;
  } else if (searching || needle || filter !== "all") {
    detail = (
      <CenteredState
        icon={<SearchIcon />}
        title="No matches for that search"
        body="Try a shorter name such as “qwen coder”, or paste a repository like unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF."
      >
        <Button onClick={clearSearch}>Clear search</Button>
      </CenteredState>
    );
  } else {
    detail = (
      <CenteredState
        icon={<CompassIcon />}
        title="Pick a model"
        body="Choose one on the left to see its sizes and download it."
      />
    );
  }

  const summary = loading
    ? "Searching Hugging Face"
    : searching
      ? `${rows.length} GGUF ${rows.length === 1 ? "repository" : "repositories"} on Hugging Face`
      : `${rows.length} recommended ${rows.length === 1 ? "model" : "models"}`;
  const fitFor = pc
    ? `fit for ${
        pc.gpuName && pc.gpuTotal !== null
          ? `${pc.gpuName} ${formatBytes(pc.gpuTotal)} + `
          : ""
      }${formatBytes(pc.hardware.ramFree)} RAM`
    : null;

  return (
    <AppShellPanel label="Discover">
      <AppShellToolbar title="Discover">
        <SearchField ref={searchRef} value={query} onChange={setQuery} />
        <KindSegments value={filter} onChange={setFilter} />
        <SortSelect value={sort} onChange={setSort} />
        <Button
          variant="outline"
          size="sm"
          className="h-7 border-line-strong"
          disabled={compareEntries.length < 2}
          aria-pressed={comparing}
          aria-keyshortcuts="Control+M Meta+M"
          title={
            compareEntries.length < 2
              ? "Tick two or three models to compare"
              : undefined
          }
          onClick={() => (comparing ? hideCompare() : showCompare())}
        >
          Compare
          {compareEntries.length > 0 ? (
            <span className="inline-flex h-[17px] items-center rounded-full bg-accent-soft px-1.5 font-medium text-[11.5px] text-accent-text">
              {compareEntries.length}
            </span>
          ) : null}
          <Shortcut keys={DISCOVER_KEYS.compare} />
        </Button>
      </AppShellToolbar>
      <div className="flex min-h-0 flex-1">
        <section
          aria-label="Models"
          className="flex w-[540px] shrink-0 flex-col border-r"
        >
          <p
            aria-live="polite"
            className="flex h-8 shrink-0 items-center gap-3 border-b px-4 text-muted-foreground text-xs"
          >
            <span>{summary}</span>
            {fitFor && !listError ? (
              <span className="ml-auto truncate">{fitFor}</span>
            ) : null}
          </p>
          <div className="flex min-h-0 flex-1 flex-col overflow-auto">
            {loading && rows.length === 0 ? (
              <DiscoverListSkeleton />
            ) : listError ? (
              <p role="alert" className="px-4 py-5 text-destructive text-sm">
                Could not load models.
              </p>
            ) : rows.length === 0 ? (
              <p className="px-4 py-5 text-muted-foreground text-sm">
                {searching
                  ? `Nothing on Hugging Face matches “${deferred.trim()}”.`
                  : "No recommended model matches."}
              </p>
            ) : (
              <DiscoverListbox
                rows={rows}
                selected={selected?.repo ?? null}
                onPick={setPicked}
                onToggleCompare={(row) =>
                  toggleCompare({ repo: row.repo, name: row.name })
                }
              />
            )}
          </div>
          <CompareTray />
        </section>
        <aside
          aria-label="Model details"
          className="flex min-w-0 flex-1 flex-col bg-pane"
        >
          {comparing && compareEntries.length >= 2 ? (
            <CompareView entries={compareEntries} pc={pc}>
              <CompareViewHeader />
              <CompareViewBody>
                <CompareColumns />
                <CompareFitChart />
                <div className="grid grid-cols-1 border-b xl:grid-cols-2 xl:divide-x">
                  <CompareQuantChart />
                  <ComparePopularityChart />
                </div>
                <CompareSpecs />
                <CompareScores />
              </CompareViewBody>
            </CompareView>
          ) : (
            detail
          )}
        </aside>
      </div>
    </AppShellPanel>
  );
}
