import { SearchIcon, WifiOffIcon } from "lucide-react";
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
import { MAX_COMPARE } from "@/domain/compare";
import {
  arrangeItems,
  buildItem,
  type DiscoverFilter,
  type DiscoverItem,
  type DiscoverSort,
} from "@/domain/discover";
import {
  DISCOVER_KEYS,
  isCompareKey,
  isSearchKey,
} from "@/domain/discover-keys";
import { itemNote } from "@/domain/discover-notes";
import { pickForPc, suggestedFiles } from "@/domain/discover-pick";
import { AppShellInspector, AppShellPanel } from "@/features/shell/app-shell";
import { isMac } from "@/lib/platform";
import {
  useModelSearch,
  useRecommended,
  useRepoInfos,
  useStartDownload,
} from "@/queries/downloads";
import { useModelScan } from "@/queries/models";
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
import { PickBanner } from "./discover-pick";
import { DownloadsStrip } from "./discover-strip";
import {
  ModelDetail,
  ModelDetailActions,
  ModelDetailHeader,
  ModelDetailLink,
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

const SORT_NOTES: Record<DiscoverSort, string> = {
  fit: "fits your PC first",
  downloads: "most downloaded",
  newest: "newest first",
};

export function DiscoverScreen() {
  const pc = usePc();
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const [filter, setFilter] = useState<DiscoverFilter>("all");
  const [sort, setSort] = useState<DiscoverSort>("fit");
  const [picked, setPicked] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const compareEntries = useCompare((s) => s.entries);
  const comparing = useCompare((s) => s.open);
  const toggleCompare = useCompare((s) => s.toggle);
  const showCompare = useCompare((s) => s.show);
  const hideCompare = useCompare((s) => s.hide);
  const searchRef = useRef<HTMLInputElement>(null);
  const startDownload = useStartDownload();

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
  // Fit marks need file sizes. For the short recommended list look them up; for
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
            likes: hit.likes,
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

  const decorate = (item: DiscoverItem): DiscoverRowData => {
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
    const info = infos.get(item.repo);
    const hit = hits.find((h) => h.repo === item.repo);
    const entry = recommendedList.find((r) => r.repo === item.repo);
    return {
      ...item,
      note,
      noteTone,
      licence: info?.about.licence ?? hit?.licence ?? entry?.licence ?? null,
      gated: info?.gated ?? false,
      getFiles: suggestedFiles(info, hardware),
    };
  };

  // The pick comes from the whole curated list, not from what the filter or
  // the search box leaves.
  const showPick = !searching && needle === "" && filter === "all";
  const taken = new Set(
    items
      .filter((item) => decorate(item).noteTone !== "muted")
      .map((i) => i.repo),
  );
  const pickItem = showPick ? pickForPc(items, taken) : null;
  const pickRow = pickItem ? decorate(pickItem) : null;
  const pickEntry =
    recommendedList.find((r) => r.repo === pickRow?.repo) ?? null;

  const rows = arrangeItems(local, filter, sort)
    .filter((item) => item.repo !== pickRow?.repo)
    .map(decorate);

  const listError = searching ? search.error : recommended.error;
  const loading = searching ? search.isFetching : recommended.isPending;
  const pool = pickRow ? [pickRow, ...rows] : rows;
  const selected = pool.find((r) => r.repo === picked) ?? pool[0] ?? null;
  const selectedEntry =
    recommendedList.find((r) => r.repo === selected?.repo) ?? null;
  const inspecting = !closed && !listError && selected !== null;

  // "/" jumps to the search field, Ctrl+E flips the compare view and Esc
  // closes the inspector.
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
        return;
      }
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !typing &&
        !document.querySelector('[data-popup-open], [role="dialog"]')
      ) {
        setClosed(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showCompare, hideCompare]);

  const open = (repo: string) => {
    setPicked(repo);
    setClosed(false);
  };
  const get = (row: DiscoverRowData) => {
    if (!row.getFiles || startDownload.isPending) return;
    startDownload.mutate({ repo: row.repo, files: row.getFiles });
  };
  const clearSearch = () => {
    setQuery("");
    setFilter("all");
    setPicked(null);
  };

  if (comparing && compareEntries.length >= 2) {
    return (
      <AppShellPanel label="Compare models">
        <CompareView entries={compareEntries} pc={pc}>
          <CompareViewHeader />
          <CompareViewBody>
            <CompareColumns />
            <CompareFitChart />
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              <CompareQuantChart />
              <ComparePopularityChart />
            </div>
            <CompareSpecs />
            <CompareScores />
          </CompareViewBody>
        </CompareView>
      </AppShellPanel>
    );
  }

  const noun = searching
    ? rows.length === 1
      ? "repository"
      : "repositories"
    : rows.length === 1
      ? "model"
      : "models";
  const count = rows.length + (pickRow ? 1 : 0);
  const fitFor = pc
    ? `fit for ${
        pc.gpuName && pc.gpuTotal !== null
          ? `${pc.gpuName} ${formatBytes(pc.gpuTotal)} + `
          : ""
      }${formatBytes(pc.hardware.ramFree)} RAM`
    : null;

  let results: ReactNode;
  if (listError) {
    results = (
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
  } else if (loading && rows.length === 0) {
    results = <DiscoverListSkeleton />;
  } else if (rows.length === 0 && !pickRow) {
    results = (
      <CenteredState
        icon={<SearchIcon />}
        title="No matches for that search"
        body={
          searching
            ? `Nothing on Hugging Face matches “${deferred.trim()}”. Try a shorter name such as “qwen coder”, or paste a repository like unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF.`
            : "No recommended model matches. Try another filter, or search all of Hugging Face."
        }
      >
        <Button onClick={clearSearch}>Clear search</Button>
      </CenteredState>
    );
  } else {
    results = (
      <DiscoverListbox
        rows={rows}
        selected={inspecting ? (selected?.repo ?? null) : null}
        onPick={open}
        onGet={get}
        onToggleCompare={(row) =>
          toggleCompare({ repo: row.repo, name: row.name })
        }
      />
    );
  }

  return (
    <>
      <AppShellPanel label="Discover">
        <div className="flex shrink-0 items-center gap-3 px-7 pt-5">
          <h1 className="flex-1 font-bold text-[26px] tracking-tight">
            Discover
          </h1>
          <SearchField ref={searchRef} value={query} onChange={setQuery} />
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 px-7 pt-3.5">
          <KindSegments value={filter} onChange={setFilter} />
          <span className="flex-1" />
          <SortSelect value={sort} onChange={setSort} />
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-7 pt-3.5 pb-3">
          {pickRow && !listError ? (
            <PickBanner
              row={pickRow}
              summary={pickEntry?.summary ?? null}
              onGet={get}
              onChoose={open}
            />
          ) : null}
          {startDownload.error ? (
            <p role="alert" className="text-destructive text-sm">
              {startDownload.error.message}
            </p>
          ) : null}
          {listError ? null : (
            <div className="flex items-baseline gap-3">
              <h2 aria-live="polite" className="font-semibold text-[15px]">
                {loading && count === 0
                  ? "Searching Hugging Face"
                  : `${searching ? "Results" : "Popular"}, ${SORT_NOTES[sort]}`}
                {loading && count === 0 ? null : (
                  <span className="ml-2 font-normal text-[12.5px] text-muted-foreground">
                    {count.toLocaleString("en")} {noun}
                  </span>
                )}
              </h2>
              <span className="ml-auto hidden truncate text-muted-foreground text-xs xl:inline">
                {fitFor}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-7 shrink-0 border-line-strong text-xs"
                disabled={compareEntries.length < 2}
                aria-pressed={comparing}
                aria-keyshortcuts="Control+E Meta+E"
                title={
                  compareEntries.length < 2
                    ? "Tick two or three models to compare"
                    : undefined
                }
                onClick={() => (comparing ? hideCompare() : showCompare())}
              >
                {compareEntries.length > 0
                  ? `Compare ${compareEntries.length} of ${MAX_COMPARE}`
                  : "Compare"}
                <Shortcut keys={DISCOVER_KEYS.compare} />
              </Button>
            </div>
          )}
          {results}
        </div>
        <div className="flex shrink-0 flex-col gap-1.5 px-7 pb-3">
          <CompareTray />
          <DownloadsStrip />
        </div>
      </AppShellPanel>
      {inspecting && selected ? (
        <AppShellInspector label={selectedEntry?.name ?? selected.name}>
          <ModelDetail
            key={selected.repo}
            repo={selected.repo}
            title={selectedEntry?.name ?? selected.name}
            summary={selectedEntry?.summary ?? null}
            pc={pc}
            onClose={() => setClosed(true)}
          >
            <ModelDetailHeader />
            <ModelDetailStats />
            <ModelDetailSummary />
            <ModelDetailNotices />
            <ModelDetailOnPc />
            <ModelDetailProgress />
            <ModelDetailSizes />
            <ModelDetailActions />
            <ModelDetailFiles />
            <ModelDetailLink />
          </ModelDetail>
        </AppShellInspector>
      ) : null}
    </>
  );
}
