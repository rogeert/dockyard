import {
  CompassIcon,
  DownloadIcon,
  ExternalLinkIcon,
  LockIcon,
  SearchIcon,
} from "lucide-react";
import { useDeferredValue, useState } from "react";
import { DownloadRow } from "@/components/download-row";
import {
  SplitView,
  SplitViewDetail,
  SplitViewList,
  SplitViewListBody,
  SplitViewListHeader,
} from "@/components/split-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatBytes } from "@/domain/bytes";
import {
  defaultQuant,
  downloadFor,
  type QuantOption,
  quantOptions,
} from "@/domain/downloads";
import { openExternal } from "@/lib/tauri/open";
import {
  useModelSearch,
  useRecommended,
  useRepoFiles,
  useStartDownload,
} from "@/queries/downloads";
import { useModelScan } from "@/queries/models";
import { useDownloads } from "@/state/downloads";
import { useLayout } from "@/state/layout";

type Source = "recommended" | "huggingface";

type ListItem = { repo: string; title: string; note: string };

export function DiscoverScreen() {
  const [source, setSource] = useState<Source>("recommended");
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const [picked, setPicked] = useState<string | null>(null);
  const recommended = useRecommended();
  const search = useModelSearch(source === "huggingface" ? deferred : "");

  const needle = query.trim().toLowerCase();
  const items: ListItem[] =
    source === "recommended"
      ? (recommended.data ?? [])
          .filter((r) =>
            `${r.name} ${r.repo} ${r.tags.join(" ")}`
              .toLowerCase()
              .includes(needle),
          )
          .map((r) => ({ repo: r.repo, title: r.name, note: r.repo }))
      : (search.data ?? []).map((hit) => {
          const slash = hit.repo.indexOf("/");
          return {
            repo: hit.repo,
            title: hit.repo.slice(slash + 1),
            note: `${hit.repo.slice(0, slash)}, ${hit.downloads.toLocaleString("en")} downloads`,
          };
        });
  const selected =
    items.find((item) => item.repo === picked) ?? items[0] ?? null;
  const info = recommended.data?.find((r) => r.repo === selected?.repo) ?? null;
  const listError = source === "recommended" ? recommended.error : search.error;

  return (
    <SplitView>
      <SplitViewList label="Discover">
        <SplitViewListHeader title="Discover">
          <ToggleGroup
            aria-label="Source"
            variant="outline"
            spacing={0}
            className="w-full"
            value={[source]}
            onValueChange={(values) => {
              const next = values[0];
              if (next === "recommended" || next === "huggingface") {
                setSource(next);
                setPicked(null);
              }
            }}
          >
            <ToggleGroupItem
              value="recommended"
              className="flex-1 aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
            >
              Recommended
            </ToggleGroupItem>
            <ToggleGroupItem
              value="huggingface"
              className="flex-1 aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
            >
              Hugging Face
            </ToggleGroupItem>
          </ToggleGroup>
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={
                source === "recommended"
                  ? "Filter recommended models"
                  : "Search Hugging Face, e.g. qwen coder"
              }
              aria-label="Search models"
              className="bg-background pl-8"
            />
          </div>
        </SplitViewListHeader>
        <SplitViewListBody>
          <DiscoverList
            source={source}
            query={deferred}
            items={items}
            selected={selected?.repo ?? null}
            onPick={setPicked}
            loading={
              source === "recommended"
                ? recommended.isPending
                : search.isFetching
            }
            error={listError?.message ?? null}
          />
        </SplitViewListBody>
      </SplitViewList>
      <SplitViewDetail>
        {selected ? (
          <RepoDetail
            key={selected.repo}
            repo={selected.repo}
            title={info?.name ?? selected.title}
            summary={info?.summary ?? null}
            licence={info?.licence ?? null}
          />
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CompassIcon />
              </EmptyMedia>
              <EmptyTitle>Pick a model</EmptyTitle>
              <EmptyDescription>
                Choose one on the left to see its sizes and download it.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </SplitViewDetail>
    </SplitView>
  );
}

function DiscoverList({
  source,
  query,
  items,
  selected,
  onPick,
  loading,
  error,
}: {
  source: Source;
  query: string;
  items: ListItem[];
  selected: string | null;
  onPick: (repo: string) => void;
  loading: boolean;
  error: string | null;
}) {
  if (error) {
    return (
      <p role="alert" className="px-4 py-6 text-destructive text-sm">
        {error}
      </p>
    );
  }
  if (source === "huggingface" && query.trim().length < 2) {
    return (
      <p className="px-4 py-6 text-muted-foreground text-sm">
        Type at least two letters to search GGUF models on Hugging Face.
      </p>
    );
  }
  if (loading && items.length === 0) {
    return (
      <div aria-busy="true" className="flex flex-col gap-3 p-4">
        {["a", "b", "c", "d"].map((key) => (
          <div key={key} className="flex flex-col gap-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        ))}
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <p className="px-4 py-6 text-muted-foreground text-sm">
        Nothing matches “{query}”.
      </p>
    );
  }
  return (
    <div role="listbox" aria-label="Models" className="flex flex-col">
      {items.map((item) => (
        <button
          key={item.repo}
          type="button"
          role="option"
          aria-selected={item.repo === selected}
          onClick={() => onPick(item.repo)}
          className="flex w-full flex-col gap-1 border-b px-4 py-[11px] text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-selected:bg-accent-soft"
        >
          <span className="truncate font-semibold">{item.title}</span>
          <span className="truncate text-muted-foreground text-xs">
            {item.note}
          </span>
        </button>
      ))}
    </div>
  );
}

function RepoDetail({
  repo,
  title,
  summary,
  licence,
}: {
  repo: string;
  title: string;
  summary: string | null;
  licence: string | null;
}) {
  const files = useRepoFiles(repo);
  const scan = useModelScan();
  const downloads = useDownloads((s) => s.downloads);
  const start = useStartDownload();
  const showSection = useLayout((s) => s.showSection);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const options = files.data ? quantOptions(files.data.files) : [];
  const choice =
    options.find((o) => o.key === pickedKey) ?? defaultQuant(options);
  const download = choice ? downloadFor(downloads, repo, choice) : null;
  const onDisk = (option: QuantOption) =>
    option.files.every((f) =>
      scan.data?.models.some((m) =>
        m.files.some((mf) => mf.path === `${repo}/${f.path}`),
      ),
    );

  return (
    <div className="flex flex-col gap-5 px-7 py-6">
      <div className="flex flex-col gap-1.5">
        <span className="text-muted-foreground text-sm">{repo}</span>
        <h2 className="font-bold text-[28px] leading-tight">{title}</h2>
        {summary ? (
          <p className="max-w-[60ch] text-muted-foreground leading-relaxed">
            {summary}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          {licence ? (
            <Badge variant="outline" className="rounded-sm">
              {licence}
            </Badge>
          ) : null}
          {files.data?.gated ? (
            <Badge variant="outline" className="rounded-sm text-warning">
              <LockIcon />
              Licence must be accepted on Hugging Face
            </Badge>
          ) : null}
          <Button
            variant="link"
            size="sm"
            className="h-auto px-0 text-accent-text"
            onClick={() => openExternal(`https://huggingface.co/${repo}`)}
          >
            Model card on Hugging Face
            <ExternalLinkIcon />
          </Button>
        </div>
      </div>

      {files.isPending ? (
        <div aria-busy="true" className="flex flex-col gap-2">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : files.isError ? (
        <p role="alert" className="text-destructive text-sm">
          {files.error.message}
        </p>
      ) : options.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          This repository has no GGUF files Dockyard can verify.
        </p>
      ) : (
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold text-sm">Choose a size</h3>
          <RadioGroup
            aria-label="Size"
            value={choice?.key ?? ""}
            onValueChange={(value) => {
              if (typeof value === "string") setPickedKey(value);
            }}
            className="gap-0 overflow-hidden rounded-md border"
          >
            {options.map((option) => (
              // biome-ignore lint/a11y/noLabelWithoutControl: the radio inside is the control.
              <label
                key={option.key}
                className="flex cursor-pointer items-center gap-3.5 border-b px-3.5 py-3 last:border-b-0 has-data-checked:bg-accent-soft"
              >
                <RadioGroupItem
                  value={option.key}
                  disabled={!option.complete}
                />
                <span className="w-32 font-medium font-mono text-sm">
                  {option.label}
                </span>
                <span className="w-24 tabular-nums">
                  {formatBytes(option.size)}
                </span>
                <span className="flex-1 text-muted-foreground text-xs">
                  {option.files.length > 1
                    ? `${option.files.length} parts`
                    : ""}
                  {option.complete ? "" : " Missing parts on Hugging Face"}
                </span>
                {onDisk(option) ? (
                  <span className="text-success text-xs">In your library</span>
                ) : null}
              </label>
            ))}
          </RadioGroup>
        </section>
      )}

      {choice ? (
        <div className="flex flex-col gap-3 rounded-md border bg-pane p-4">
          {download && download.state.state !== "done" ? (
            <DownloadRow download={download} />
          ) : onDisk(choice) ? (
            <div className="flex items-center gap-3">
              <span className="flex-1 text-sm">
                {choice.label} is in your library.
              </span>
              <Button variant="outline" onClick={() => showSection("models")}>
                Open in Models
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <span className="flex-1 text-muted-foreground text-sm">
                {files.data?.gated
                  ? "This model needs its licence accepted on Hugging Face and a sign-in, which Dockyard does not support yet."
                  : "Saved to your models folder. The SHA-256 is checked before the file is used."}
              </span>
              <Button
                onClick={() =>
                  start.mutate({
                    repo,
                    files: choice.files.map((f) => f.path),
                  })
                }
                disabled={start.isPending || files.data?.gated === true}
              >
                <DownloadIcon />
                Download {formatBytes(choice.size)}
              </Button>
            </div>
          )}
          {start.error ? (
            <p role="alert" className="text-destructive text-sm">
              {start.error.message}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
