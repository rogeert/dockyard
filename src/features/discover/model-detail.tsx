import { DownloadIcon, ExternalLinkIcon, LockIcon } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Shortcut } from "@/components/shortcut";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/domain/bytes";
import { MAX_COMPARE } from "@/domain/compare";
import {
  bestChoice,
  formatContext,
  formatCount,
  formatParameters,
  KIND_LABELS,
  modelKind,
  type SizeChoice,
  sizeChoices,
} from "@/domain/discover";
import { DISCOVER_KEYS } from "@/domain/discover-keys";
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
import { useSettings } from "@/queries/settings";
import { useDownloads } from "@/state/downloads";
import { useLayout } from "@/state/layout";
import { useCompare } from "./compare-store";
import type { PcSummary } from "./use-hardware";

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

/** The name, what it is for, and a link to its page on Hugging Face. */
export function ModelDetailHeader() {
  const d = useModelDetail();
  const kind = modelKind({
    repo: d.repo,
    pipeline: d.info?.about.pipeline ?? null,
    hasProjector: d.info?.about.hasProjector,
  });
  const caps = [KIND_LABELS[kind]];
  if (d.info?.about.hasProjector && kind !== "vision") caps.push("Vision");
  if (d.info?.gated) caps.push("Gated");

  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 break-words font-semibold text-[17px] leading-6">
          {d.title}
        </h2>
        <ul className="flex shrink-0 flex-wrap gap-1.5">
          {caps.map((cap) => (
            <li
              key={cap}
              className="inline-flex h-5 items-center rounded-full bg-rail px-2 font-medium text-[11.5px] text-foreground-2"
            >
              {cap}
            </li>
          ))}
        </ul>
        <Button
          variant="outline"
          size="sm"
          className="ml-auto h-[26px] shrink-0 border-line-strong"
          onClick={() => openExternal(`https://huggingface.co/${d.repo}`)}
        >
          Hugging Face
          <ExternalLinkIcon />
        </Button>
      </div>
      <span className="truncate font-mono text-muted-foreground text-xs">
        {d.repo}
      </span>
    </div>
  );
}

/** The gated notice and any failure to start a download. */
export function ModelDetailNotices() {
  const d = useModelDetail();
  if (!d.info?.gated && !d.start.error) return null;
  return (
    <div className="flex flex-col gap-2 border-b px-5 py-3">
      {d.info?.gated ? (
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-md bg-warning-soft px-3 py-2 text-[12.5px] text-warning"
        >
          <LockIcon className="mt-0.5 size-3.5 shrink-0" />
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
    </div>
  );
}

export function ModelDetailStats() {
  const d = useModelDetail();
  const about = d.info?.about;
  const stats: [string, string | null][] = [
    ["Parameters", about ? formatParameters(about.parameters) : null],
    ["Context", about ? formatContext(about.contextLength) : null],
    ["Licence", about ? (about.licence ?? "—") : null],
    ["Downloads", about ? formatCount(about.downloads) : null],
    ["Likes", about ? formatCount(about.likes) : null],
    ["Architecture", about ? (about.architecture ?? "—") : null],
  ];
  return (
    <dl className="mt-3.5 grid grid-cols-3 gap-x-4 gap-y-2.5">
      {stats.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col">
          <dt className="text-muted-foreground text-xs">{label}</dt>
          <dd className="truncate font-medium" title={value ?? undefined}>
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
  return (
    <p className="mt-3 max-w-[70ch] text-foreground-2 leading-relaxed">
      {summary}
    </p>
  );
}

/** Where the file goes, and the actions: compare and download. */
export function ModelDetailActions() {
  const d = useModelDetail();
  const settings = useSettings();
  const ticked = useCompare((s) => s.entries.some((e) => e.repo === d.repo));
  const full = useCompare((s) => s.entries.length >= MAX_COMPARE);
  const toggle = useCompare((s) => s.toggle);
  const showSection = useLayout((s) => s.showSection);
  const showModel = useLayout((s) => s.showModel);

  const activeDownload =
    d.download && d.download.state.state !== "done" ? d.download : null;
  const canDownload =
    !d.installed && !activeDownload && d.choice !== null && !d.info?.gated;
  const { choice, start, repo } = d;
  const download = () => {
    if (!choice || start.isPending) return;
    start.mutate({ repo, files: choice.option.files.map((f) => f.path) });
  };

  // Enter downloads while the list has focus. A focused button keeps its own
  // Enter, and so does a field, so those are left alone.
  useEffect(() => {
    if (!canDownload) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.ctrlKey || event.metaKey) return;
      const active = document.activeElement;
      if (active?.getAttribute("role") !== "option") return;
      event.preventDefault();
      download();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const free = d.pc?.diskFree ?? null;
  return (
    <div className="flex min-h-14 shrink-0 items-center gap-2.5 border-t bg-pane px-5 py-2">
      <div className="flex min-w-0 flex-col">
        <span className="text-muted-foreground text-xs">Saves to</span>
        <span
          className="truncate font-mono text-[11.5px]"
          title={settings.data?.modelsDir}
        >
          {settings.data?.modelsDir ?? "Models folder"}
          {free !== null ? ` · ${formatBytes(free)} free` : ""}
        </span>
      </div>
      <Button
        variant="outline"
        size="sm"
        className="ml-auto h-7 border-line-strong"
        disabled={full && !ticked}
        aria-keyshortcuts="C"
        onClick={() => toggle({ repo, name: d.title })}
      >
        {ticked ? "Remove from compare" : "Add to compare"}
        <Shortcut keys={DISCOVER_KEYS.addToCompare} />
      </Button>
      {d.installed ? (
        <Button
          variant="outline"
          size="sm"
          className="h-7 border-line-strong"
          onClick={() =>
            d.installed?.modelId
              ? showModel(d.installed.modelId)
              : showSection("library")
          }
        >
          Open in Models
        </Button>
      ) : activeDownload ? (
        <Button
          variant="outline"
          size="sm"
          className="h-7 border-line-strong"
          onClick={() => showSection("downloads")}
        >
          {downloadLabel(activeDownload)}
        </Button>
      ) : choice ? (
        <Button
          size="sm"
          className="h-7"
          disabled={start.isPending || d.info?.gated === true}
          onClick={download}
        >
          <DownloadIcon />
          Download {formatBytes(choice.option.size)}
          {canDownload ? (
            <Shortcut
              keys={DISCOVER_KEYS.download}
              className="border-current bg-transparent text-inherit opacity-80"
            />
          ) : null}
        </Button>
      ) : null}
    </div>
  );
}
