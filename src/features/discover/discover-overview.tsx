import { RefreshCwIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/domain/bytes";
import {
  buildItem,
  type DiscoverItem,
  FIT_LABELS,
  repoAuthor,
} from "@/domain/discover";
import { isWithinDays, itemNote } from "@/domain/discover-notes";
import {
  useModelSearch,
  useRecommended,
  useRepoInfos,
} from "@/queries/downloads";
import { useModelScan } from "@/queries/models";
import { useDownloads } from "@/state/downloads";
import type { PcSummary } from "@/state/pc";

const PER_SECTION = 6;
/** Only this many recommended repositories are looked up for fit. */
const LOOKUP_LIMIT = 30;

function pcLine(pc: PcSummary | null): string {
  if (!pc) return "Reading this computer's hardware";
  const ram = `${formatBytes(pc.ramTotal)} RAM`;
  return pc.gpuName && pc.gpuTotal !== null
    ? `${pc.gpuName} with ${formatBytes(pc.gpuTotal)} of GPU memory, ${ram}`
    : `No GPU reading, so models run from RAM, ${ram}`;
}

type RowData = DiscoverItem & { note: string };

/** A card with a title and one row per model. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="divide-y overflow-hidden rounded-xl border bg-card"
    >
      <h3 className="px-4 py-3 font-semibold text-sm">{title}</h3>
      {children}
    </section>
  );
}

function SectionRow({
  row,
  onOpen,
}: {
  row: RowData;
  onOpen: (repo: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(row.repo)}
      className="flex w-full items-center gap-4 px-4 py-2 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{row.name}</span>
        <span className="truncate text-muted-foreground text-xs">
          {[repoAuthor(row.repo), row.note].filter(Boolean).join(", ")}
        </span>
      </span>
      {row.fit ? (
        <span className="text-muted-foreground text-xs">
          {FIT_LABELS[row.fit]}
        </span>
      ) : null}
      {row.size !== null ? (
        <span className="w-16 text-right text-[13px] text-muted-foreground tabular-nums">
          {formatBytes(row.size)}
        </span>
      ) : null}
    </button>
  );
}

function SectionLoading() {
  return (
    <div aria-busy="true" className="flex flex-col gap-3 px-4 py-3">
      <span className="sr-only">Loading models</span>
      {["a", "b", "c"].map((key) => (
        <Skeleton key={key} className="h-8" />
      ))}
    </div>
  );
}

function SectionOffline({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex items-center gap-3 px-4 py-3">
      <span className="flex-1 text-muted-foreground">
        Can't reach Hugging Face. Check your connection, then try again.
      </span>
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RefreshCwIcon />
        Try again
      </Button>
    </div>
  );
}

/** Browse: what is likely to run well here, what is popular and what is new. */
export function DiscoverOverview({
  pc,
  onOpen,
}: {
  pc: PcSummary | null;
  onOpen: (repo: string) => void;
}) {
  const recommended = useRecommended();
  const popular = useModelSearch("gguf", "downloads");
  const newest = useModelSearch("gguf", "newest");
  const scan = useModelScan();
  const downloads = useDownloads((s) => s.downloads);

  const recommendedList = recommended.data ?? [];
  const infos = useRepoInfos(
    recommendedList.slice(0, LOOKUP_LIMIT).map((r) => r.repo),
    true,
  );
  const hits = [...(popular.data ?? []), ...(newest.data ?? [])];
  // Hits only use details already cached, to avoid one request per row.
  const hitInfos = useRepoInfos(
    [...new Set(hits.map((h) => h.repo))].slice(0, 2 * PER_SECTION),
    false,
  );

  const hardware = pc?.hardware ?? null;
  const now = Date.now();
  const toRow = (item: DiscoverItem): RowData => {
    const download = downloads.find((d) => d.repo === item.repo);
    const owned =
      scan.data?.models.some((m) =>
        m.files.some((f) => f.path.startsWith(`${item.repo}/`)),
      ) ?? false;
    const note = itemNote(item, download, owned, now, false);
    return { ...item, note };
  };

  const fits = recommendedList
    .map((r) => ({
      ...buildItem(
        { repo: r.repo, pipeline: null, tags: r.tags },
        infos.get(r.repo),
        hardware,
      ),
      name: r.name,
    }))
    .filter((item) => item.fit === "gpu" || item.fit === "ram")
    .slice(0, PER_SECTION)
    .map(toRow);

  const fromHits = (list: typeof hits) =>
    list.slice(0, PER_SECTION).map((hit) =>
      toRow(
        buildItem(
          {
            repo: hit.repo,
            pipeline: hit.pipeline,
            downloads: hit.downloads,
            updated: hit.createdAt,
          },
          hitInfos.get(hit.repo),
          hardware,
        ),
      ),
    );
  const popularRows = fromHits(popular.data ?? []);
  const newRows = fromHits(
    (newest.data ?? []).filter((h) => isWithinDays(h.createdAt, 31, now)),
  );

  const rows = (list: RowData[]) =>
    list.map((row) => <SectionRow key={row.repo} row={row} onOpen={onOpen} />);

  return (
    <div className="flex flex-col gap-4 p-6">
      <header>
        <h2 className="font-semibold text-2xl leading-8">Picks for this PC</h2>
        <p className="text-[13px] text-muted-foreground">{pcLine(pc)}</p>
      </header>

      <Section
        title={hardware?.gpu === null ? "Fits your RAM" : "Fits your GPU"}
      >
        {recommended.isPending || !pc ? (
          <SectionLoading />
        ) : recommended.isError ? (
          <SectionOffline onRetry={() => recommended.refetch()} />
        ) : fits.length === 0 ? (
          <p className="px-4 py-3 text-muted-foreground">
            No recommended model fits this PC's memory
          </p>
        ) : (
          rows(fits)
        )}
      </Section>

      <Section title="Popular on Hugging Face">
        {popular.isPending ? (
          <SectionLoading />
        ) : popular.isError ? (
          <SectionOffline onRetry={() => popular.refetch()} />
        ) : (
          rows(popularRows)
        )}
      </Section>

      {newest.isError || newest.isPending || newRows.length > 0 ? (
        <Section title="New this month">
          {newest.isPending ? (
            <SectionLoading />
          ) : newest.isError ? (
            <SectionOffline onRetry={() => newest.refetch()} />
          ) : (
            rows(newRows)
          )}
        </Section>
      ) : null}
    </div>
  );
}
