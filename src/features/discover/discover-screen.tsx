import {
  CompassIcon,
  LayoutGridIcon,
  SearchIcon,
  WifiOffIcon,
} from "lucide-react";
import { type ReactNode, useDeferredValue, useState } from "react";
import {
  SplitView,
  SplitViewDetail,
  SplitViewList,
  SplitViewListBody,
  SplitViewListHeader,
} from "@/components/split-view";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import {
  arrangeItems,
  buildItem,
  type DiscoverFilter,
  type DiscoverSort,
  type ModelKind,
} from "@/domain/discover";
import { itemNote } from "@/domain/discover-notes";
import {
  useModelSearch,
  useRecommended,
  useRepoInfos,
} from "@/queries/downloads";
import { useModelScan } from "@/queries/models";
import { useSystemSamples } from "@/queries/system";
import { useDownloads } from "@/state/downloads";
import { FilterChips, SortControl } from "./discover-filters";
import {
  DiscoverListbox,
  DiscoverListSkeleton,
  type DiscoverRowData,
} from "./discover-list";
import { DiscoverOverview } from "./discover-overview";
import {
  ModelDetail,
  ModelDetailHeader,
  ModelDetailNotices,
  ModelDetailStats,
  ModelDetailSummary,
} from "./model-detail";
import {
  ModelDetailInfo,
  ModelDetailOnPc,
  ModelDetailProgress,
} from "./model-detail-aside";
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
  // Search is the start (owner, 2026-12-19); the overview is one click away.
  const [view, setView] = useState<"overview" | "browse">("browse");
  // Set when the person typed into the overview's field, so the list's own
  // field takes over the cursor.
  const [focusSearch, setFocusSearch] = useState(false);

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
  const infos = useRepoInfos(
    picked && !lookup.includes(picked) ? [...lookup, picked] : lookup,
    !searching,
  );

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
  // A card on the overview can open a repo that is not in this list.
  const opened: DiscoverRowData | null =
    picked && !rows.some((r) => r.repo === picked)
      ? {
          ...buildItem(
            { repo: picked, pipeline: null },
            infos.get(picked),
            hardware,
          ),
          note: "",
          noteTone: "muted",
        }
      : null;
  const selected =
    rows.find((r) => r.repo === picked) ?? opened ?? rows[0] ?? null;
  const recommendedEntry =
    recommendedList.find((r) => r.repo === selected?.repo) ?? null;
  const showFoot = rows.length > 0;

  const showOverview = () => {
    setView("overview");
    setQuery("");
    setFilter("all");
    setPicked(null);
  };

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
      <div className="flex flex-col gap-4 px-6 py-5">
        <ModelDetail
          key={selected.repo}
          repo={selected.repo}
          title={recommendedEntry?.name ?? selected.name}
          summary={recommendedEntry?.summary ?? null}
          pc={pc}
        >
          <ModelDetailHeader />
          <ModelDetailNotices />
          <ModelDetailStats />
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_250px]">
            <div className="flex min-w-0 flex-col gap-3.5">
              <ModelDetailSummary />
              <ModelDetailSizes />
              <ModelDetailFiles />
            </div>
            <div className="flex flex-col gap-3">
              <ModelDetailOnPc />
              <ModelDetailProgress />
              <ModelDetailInfo />
            </div>
          </div>
        </ModelDetail>
      </div>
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

  if (view === "overview") {
    return (
      <SplitView>
        <SplitViewDetail>
          <DiscoverOverview
            pc={pc}
            onSearch={(text) => {
              setQuery(text);
              setFocusSearch(true);
              setView("browse");
            }}
            onCategory={(kind: ModelKind) => {
              setFilter(kind);
              setFocusSearch(false);
              setView("browse");
            }}
            onOpen={(repo) => {
              setPicked(repo);
              setFocusSearch(false);
              setView("browse");
            }}
          />
        </SplitViewDetail>
      </SplitView>
    );
  }

  return (
    <SplitView>
      <SplitViewList label="Discover">
        <SplitViewListHeader
          title="Discover"
          count={loading ? null : rows.length}
        >
          <Button
            variant="ghost"
            size="sm"
            className="-mx-2 -mt-1 self-start"
            onClick={showOverview}
          >
            <LayoutGridIcon />
            Browse picks and categories
          </Button>
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              autoFocus={focusSearch}
              placeholder="Search Hugging Face"
              aria-label="Search Hugging Face"
              className="bg-background pl-8"
            />
          </div>
          <FilterChips value={filter} onChange={setFilter} />
          <SortControl value={sort} onChange={setSort} />
        </SplitViewListHeader>
        <SplitViewListBody>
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
            />
          )}
        </SplitViewListBody>
        {showFoot ? (
          <p className="border-t px-4 py-2.5 text-muted-foreground text-xs">
            Green fits your GPU, amber spills into RAM.
          </p>
        ) : null}
      </SplitViewList>
      <SplitViewDetail>{detail}</SplitViewDetail>
    </SplitView>
  );
}
