import { RefreshCwIcon, SearchIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/domain/bytes";
import {
  buildItem,
  type DiscoverItem,
  FIT_LABELS,
  initials,
  KIND_LABELS,
  MODEL_KINDS,
  type ModelKind,
  repoAuthor,
} from "@/domain/discover";
import { isWithinDays, itemNote } from "@/domain/discover-notes";
import { cn } from "@/lib/utils";
import {
  useModelSearch,
  useRecommended,
  useRepoInfos,
} from "@/queries/downloads";
import { useModelScan } from "@/queries/models";
import { useDownloads } from "@/state/downloads";
import type { PcSummary } from "./use-hardware";

const PER_SECTION = 6;
/** Only this many recommended repositories are looked up for fit. */
const LOOKUP_LIMIT = 30;

const FIT_DOT = {
  gpu: "bg-success",
  split: "bg-warning",
  ram: "bg-warning",
  none: "bg-destructive",
} as const;

const CATEGORY_HINT: Record<ModelKind, string> = {
  chat: "General assistants",
  code: "Coding models",
  vision: "Models that read images",
  embedding: "Search and retrieval",
};

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3";

function pcLine(pc: PcSummary | null): string {
  if (!pc) return "Reading your hardware.";
  const ram = `${formatBytes(pc.ramTotal)} RAM`;
  return pc.gpuName && pc.gpuTotal !== null
    ? `${pc.gpuName}, ${formatBytes(pc.gpuTotal)} GPU memory, ${ram}`
    : `No GPU reading. Models run from RAM, ${ram}`;
}

type CardData = DiscoverItem & {
  note: string;
  noteTone: "muted" | "success" | "accent";
};

function ModelCard({
  card,
  onOpen,
}: {
  card: CardData;
  onOpen: (repo: string) => void;
}) {
  const author = repoAuthor(card.repo);
  return (
    <button
      type="button"
      onClick={() => onOpen(card.repo)}
      className="flex min-w-0 items-start gap-3 rounded-[10px] border p-3 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        aria-hidden="true"
        className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft font-extrabold text-accent-text text-xs"
      >
        {initials(author)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-2">
          {card.fit ? (
            <span
              aria-hidden="true"
              className={cn(
                "size-[7px] shrink-0 rounded-full",
                FIT_DOT[card.fit],
              )}
            />
          ) : null}
          <span className="min-w-0 flex-1 truncate font-semibold">
            {card.name}
          </span>
          {card.size !== null ? (
            <span className="text-muted-foreground text-xs tabular-nums">
              {formatBytes(card.size)}
            </span>
          ) : null}
          {card.fit ? (
            <span className="sr-only">{FIT_LABELS[card.fit]}</span>
          ) : null}
        </span>
        <span className="truncate font-mono text-muted-foreground text-xs">
          {author}
        </span>
        <span
          className={cn(
            "truncate text-xs",
            card.noteTone === "success"
              ? "text-success"
              : card.noteTone === "accent"
                ? "text-accent-text"
                : "text-muted-foreground",
          )}
        >
          {card.note}
        </span>
      </span>
    </button>
  );
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-baseline gap-2.5">
        <h2 className="font-bold text-base">{title}</h2>
        {hint ? (
          <span className="text-muted-foreground text-xs">{hint}</span>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function CardSkeletons() {
  return (
    <div aria-busy="true" className={GRID}>
      <span className="sr-only">Loading models</span>
      {["a", "b", "c", "d"].map((key) => (
        <Skeleton key={key} className="h-[68px] rounded-[10px]" />
      ))}
    </div>
  );
}

function Offline({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-center gap-3 rounded-[10px] border border-dashed px-3.5 py-3 text-sm"
    >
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

/**
 * The page Discover opens on: this PC, a search field, and cards for what is
 * likely to run well, what is popular and what is new.
 */
export function DiscoverOverview({
  pc,
  onSearch,
  onCategory,
  onOpen,
}: {
  pc: PcSummary | null;
  onSearch: (query: string) => void;
  onCategory: (kind: ModelKind) => void;
  onOpen: (repo: string) => void;
}) {
  const [text, setText] = useState("");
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
  // Hits only use details already cached, to avoid one request per card.
  const hitInfos = useRepoInfos(
    [...new Set(hits.map((h) => h.repo))].slice(0, 2 * PER_SECTION),
    false,
  );

  const hardware = pc?.hardware ?? null;
  const now = Date.now();
  const toCard = (item: DiscoverItem): CardData => {
    const download = downloads.find((d) => d.repo === item.repo);
    const owned =
      scan.data?.models.some((m) =>
        m.files.some((f) => f.path.startsWith(`${item.repo}/`)),
      ) ?? false;
    const note = itemNote(item, download, owned, now, false);
    return { ...item, note: note.text, noteTone: note.tone };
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
    .map(toCard);

  const fromHits = (list: typeof hits) =>
    list.slice(0, PER_SECTION).map((hit) =>
      toCard(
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
  const popularCards = fromHits(popular.data ?? []);
  const newCards = fromHits(
    (newest.data ?? []).filter((h) => isWithinDays(h.createdAt, 31, now)),
  );

  const go = () => {
    if (text.trim()) onSearch(text);
  };

  return (
    <div className="flex flex-col gap-6 px-6 py-5">
      <header className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="font-extrabold text-[26px] leading-8 tracking-tight">
            Discover
          </h1>
          <p className="text-muted-foreground text-sm">{pcLine(pc)}</p>
        </div>
        <div className="relative max-w-xl">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              onSearch(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") go();
            }}
            placeholder="Search Hugging Face"
            aria-label="Search Hugging Face"
            className="h-10 bg-background pl-9"
          />
        </div>
      </header>

      <Section
        title="Fits your PC"
        hint="Recommended models that run on your GPU"
      >
        {recommended.isPending || !pc ? (
          <CardSkeletons />
        ) : recommended.isError ? (
          <Offline onRetry={() => recommended.refetch()} />
        ) : fits.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No recommended model fits this PC's memory.
          </p>
        ) : (
          <div className={GRID}>
            {fits.map((card) => (
              <ModelCard key={card.repo} card={card} onOpen={onOpen} />
            ))}
          </div>
        )}
      </Section>

      <Section title="Popular on Hugging Face">
        {popular.isPending ? (
          <CardSkeletons />
        ) : popular.isError ? (
          <Offline onRetry={() => popular.refetch()} />
        ) : (
          <div className={GRID}>
            {popularCards.map((card) => (
              <ModelCard key={card.repo} card={card} onOpen={onOpen} />
            ))}
          </div>
        )}
      </Section>

      {newest.isError || newest.isPending || newCards.length > 0 ? (
        <Section title="New this month">
          {newest.isPending ? (
            <CardSkeletons />
          ) : newest.isError ? (
            <Offline onRetry={() => newest.refetch()} />
          ) : (
            <div className={GRID}>
              {newCards.map((card) => (
                <ModelCard key={card.repo} card={card} onOpen={onOpen} />
              ))}
            </div>
          )}
        </Section>
      ) : null}

      <Section title="Browse by kind">
        <div className={GRID}>
          {MODEL_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => onCategory(kind)}
              className="flex flex-col gap-0.5 rounded-[10px] border bg-pane px-3.5 py-3 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="font-semibold">{KIND_LABELS[kind]}</span>
              <span className="text-muted-foreground text-xs">
                {CATEGORY_HINT[kind]}
              </span>
            </button>
          ))}
        </div>
      </Section>
    </div>
  );
}
