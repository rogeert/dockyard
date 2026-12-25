import { DownloadIcon, ExternalLinkIcon, LockIcon } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/domain/bytes";
import {
  bestChoice,
  formatContext,
  formatCount,
  formatParameters,
  formatUpdated,
  KIND_LABELS,
  modelKind,
  type SizeChoice,
  sizeChoices,
} from "@/domain/discover";
import {
  type DownloadInfo,
  downloadFor,
  quantOptions,
  type RepoInfo,
  receivedBytes,
} from "@/domain/downloads";
import { openExternal } from "@/lib/tauri/open";
import { useRepoFiles, useStartDownload } from "@/queries/downloads";
import { useModelScan } from "@/queries/models";
import { useDownloads } from "@/state/downloads";
import { useLayout } from "@/state/layout";
import type { PcSummary } from "@/state/pc";

type DetailContext = {
  repo: string;
  title: string;
  summary: string | null;
  info: RepoInfo | undefined;
  loading: boolean;
  error: string | null;
  retry: () => void;
  pc: PcSummary | null;
  choices: SizeChoice[];
  choice: SizeChoice | null;
  best: SizeChoice | null;
  pick: (key: string) => void;
  download: DownloadInfo | null;
  /** The scanned model that has the chosen file, if it is on disk. */
  installed: { modelId: string | null } | null;
  isInstalled: (choice: SizeChoice) => boolean;
  start: ReturnType<typeof useStartDownload>;
};

const Context = createContext<DetailContext | null>(null);

export function useModelDetail(): DetailContext {
  const value = useContext(Context);
  if (!value) {
    throw new Error("Model detail parts must be used inside <ModelDetail>.");
  }
  return value;
}

/** Owns the repository, the picked size and the download for one model. */
export function ModelDetail({
  repo,
  title,
  summary,
  pc,
  children,
}: {
  repo: string;
  title: string;
  summary: string | null;
  pc: PcSummary | null;
  children: ReactNode;
}) {
  const files = useRepoFiles(repo);
  const scan = useModelScan();
  const downloads = useDownloads((s) => s.downloads);
  const start = useStartDownload();
  const [pickedKey, setPickedKey] = useState<string | null>(null);

  const info = files.data;
  const withProjector = false; // Dockyard does not download the projector.
  const choices = useMemo(
    () =>
      info && pc
        ? sizeChoices(quantOptions(info.files), pc.hardware, withProjector)
        : [],
    [info, pc],
  );
  const best = bestChoice(choices);
  const choice = choices.find((c) => c.option.key === pickedKey) ?? best;

  const installedModel = (c: SizeChoice) =>
    scan.data?.models.find((m) =>
      c.option.files.every((f) =>
        m.files.some((mf) => mf.path === `${repo}/${f.path}`),
      ),
    ) ?? null;
  const download = choice ? downloadFor(downloads, repo, choice.option) : null;
  const installedHere = choice ? installedModel(choice) : null;
  const installed =
    installedHere || download?.state.state === "done"
      ? { modelId: installedHere?.id ?? null }
      : null;

  const value: DetailContext = {
    repo,
    title,
    summary,
    info,
    loading: files.isPending || (info !== undefined && pc === null),
    error: files.error?.message ?? null,
    retry: () => {
      files.refetch();
    },
    pc,
    choices,
    choice,
    best,
    pick: setPickedKey,
    download,
    installed,
    isInstalled: (c) => installedModel(c) !== null,
    start,
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

function downloadLabel(download: DownloadInfo): string {
  const { state } = download;
  switch (state.state) {
    case "queued":
      return "Waiting to download";
    case "running": {
      const pct =
        download.total > 0
          ? Math.round(
              (receivedBytes(state, download.total) / download.total) * 100,
            )
          : 0;
      return `Downloading ${pct}%`;
    }
    case "paused":
      return "Download paused";
    case "verifying":
      return "Checking the file";
    case "done":
      return "Downloaded";
    case "failed":
      return "Download failed";
    case "cancelled":
      return "Download cancelled";
  }
}

export function ModelDetailHeader() {
  const d = useModelDetail();
  const showSection = useLayout((s) => s.showSection);
  const showModel = useLayout((s) => s.showModel);
  const kind = modelKind({
    repo: d.repo,
    pipeline: d.info?.about.pipeline ?? null,
    hasProjector: d.info?.about.hasProjector,
  });
  const caps = [KIND_LABELS[kind]];
  if (d.info?.about.hasProjector && kind !== "vision") caps.push("Vision");
  if (d.info?.gated) caps.push("Gated");

  const activeDownload =
    d.download && d.download.state.state !== "done" ? d.download : null;

  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
      <div className="flex min-w-0 flex-1 basis-48 flex-col">
        <h2 className="break-words font-semibold text-2xl leading-8">
          {d.title}
        </h2>
        <span className="truncate text-[13px] text-muted-foreground">
          {[d.repo, d.info?.about.architecture, ...caps]
            .filter(Boolean)
            .join(", ")}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          onClick={() => openExternal(`https://huggingface.co/${d.repo}`)}
        >
          <ExternalLinkIcon />
          Model card
        </Button>
        {d.installed ? (
          <Button
            variant="outline"
            onClick={() =>
              d.installed?.modelId
                ? showModel(d.installed.modelId)
                : showSection("models")
            }
          >
            Open in Models
          </Button>
        ) : activeDownload ? (
          <Button variant="outline" onClick={() => showSection("downloads")}>
            {downloadLabel(activeDownload)}
          </Button>
        ) : d.choice ? (
          <Button
            disabled={d.start.isPending || d.info?.gated === true}
            onClick={() =>
              d.start.mutate({
                repo: d.repo,
                files: d.choice?.option.files.map((f) => f.path) ?? [],
              })
            }
          >
            <DownloadIcon />
            Download {formatBytes(d.choice.option.size)}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** The gated notice and any failure to start a download. */
export function ModelDetailNotices() {
  const d = useModelDetail();
  return (
    <>
      {d.info?.gated ? (
        <div
          role="note"
          className="flex items-start gap-2 rounded-xl border bg-warning-soft px-4 py-3"
        >
          <LockIcon className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            This model is gated. Dockyard cannot download it yet, because it
            would need a Hugging Face token, which is not supported. Accept the
            licence and download it on the model card instead.
          </span>
        </div>
      ) : null}
      {d.start.error ? (
        <p role="alert" className="text-destructive text-sm">
          {d.start.error.message}
        </p>
      ) : null}
    </>
  );
}

export function ModelDetailStats() {
  const d = useModelDetail();
  const about = d.info?.about;
  const stats: [string, string | null][] = [
    ["Parameters", about ? formatParameters(about.parameters) : null],
    ["Context", about ? formatContext(about.contextLength) : null],
    ["Downloads", about ? formatCount(about.downloads) : null],
    ["Likes", about ? formatCount(about.likes) : null],
    ["Updated", about ? formatUpdated(about.lastModified, Date.now()) : null],
    ["Licence", about ? (about.licence ?? "—") : null],
  ];
  return (
    <dl className="grid shrink-0 grid-cols-[repeat(auto-fit,minmax(88px,1fr))] gap-4">
      {stats.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col">
          <dt className="text-[13px] text-muted-foreground">{label}</dt>
          <dd
            className="truncate font-medium text-base tabular-nums"
            title={value ?? undefined}
          >
            {value ?? <Skeleton className="mt-1 h-4 w-12" />}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ModelDetailSummary() {
  const { summary } = useModelDetail();
  if (!summary) return null;
  return <p className="max-w-[70ch]">{summary}</p>;
}
