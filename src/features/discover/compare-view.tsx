import { ArrowLeftIcon, DownloadIcon, RefreshCwIcon } from "lucide-react";
import { createContext, type ReactNode, useContext } from "react";
import { Shortcut } from "@/components/shortcut";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/domain/bytes";
import type { CompareModel } from "@/domain/compare";
import { bestChoice, sizeChoices } from "@/domain/discover";
import { DISCOVER_KEYS } from "@/domain/discover-keys";
import { quantOptions } from "@/domain/downloads";
import { useRepoResults, useStartDownload } from "@/queries/downloads";
import { useModelScan } from "@/queries/models";
import { useDownloads } from "@/state/downloads";
import { useLayout } from "@/state/layout";
import { type CompareEntry, useCompare } from "./compare-store";
import type { PcSummary } from "./use-hardware";

type CompareContext = {
  models: CompareModel[];
  pc: PcSummary | null;
  loading: boolean;
  error: string | null;
  retry: () => void;
  back: () => void;
};

const Context = createContext<CompareContext | null>(null);

export function useCompareView(): CompareContext {
  const value = useContext(Context);
  if (!value) {
    throw new Error("Compare parts must be used inside <CompareView>.");
  }
  return value;
}

/** Loads the ticked models and shares them with the compare parts. */
export function CompareView({
  entries,
  pc,
  children,
}: {
  entries: readonly CompareEntry[];
  pc: PcSummary | null;
  children: ReactNode;
}) {
  const hide = useCompare((s) => s.hide);
  const results = useRepoResults(entries.map((e) => e.repo));
  const models = entries.flatMap((entry): CompareModel[] => {
    const info = results.infos.get(entry.repo);
    if (!info) return [];
    const quants = quantOptions(info.files);
    const choice = pc
      ? bestChoice(sizeChoices(quants, pc.hardware, false))
      : null;
    return [{ repo: entry.repo, name: entry.name, info, choice, quants }];
  });
  const loading = results.pending && !results.error;
  return (
    <Context.Provider
      value={{
        models,
        pc,
        loading,
        error: results.error,
        retry: results.retry,
        back: hide,
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        {children}
      </div>
    </Context.Provider>
  );
}

export function CompareViewHeader() {
  const { back, models } = useCompareView();
  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-b px-5">
      <Button variant="ghost" size="sm" className="-ml-2 h-7" onClick={back}>
        <ArrowLeftIcon />
        Back to results
      </Button>
      <h2 className="font-semibold text-[15px]">
        Compare {models.length > 0 ? `${models.length} models` : "models"}
      </h2>
      <Shortcut keys={DISCOVER_KEYS.compare} className="ml-auto" />
    </div>
  );
}

/** Shows the loading or error state, or the parts when the data is ready. */
export function CompareViewBody({ children }: { children: ReactNode }) {
  const { loading, error, retry } = useCompareView();
  let content: ReactNode = children;
  if (error) {
    content = (
      <div role="alert" className="flex items-center gap-3 px-5 py-4 text-sm">
        <span className="flex-1 text-destructive">{error}</span>
        <Button variant="outline" size="sm" onClick={retry}>
          <RefreshCwIcon />
          Try again
        </Button>
      </div>
    );
  } else if (loading) {
    content = (
      <div aria-busy="true" className="flex flex-col gap-3 px-5 py-4">
        <span className="sr-only">Loading models</span>
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  return <div className="min-h-0 flex-1 overflow-auto">{content}</div>;
}

/** One column per model: who it is and how to get it. */
export function CompareColumns() {
  const { models } = useCompareView();
  return (
    <ul
      className="grid divide-x border-b"
      style={{
        gridTemplateColumns: `repeat(${models.length}, minmax(0, 1fr))`,
      }}
    >
      {models.map((model) => (
        <li key={model.repo} className="min-w-0 px-5 py-4">
          <CompareColumn model={model} />
        </li>
      ))}
    </ul>
  );
}

function CompareColumn({ model }: { model: CompareModel }) {
  const scan = useModelScan();
  const downloads = useDownloads((s) => s.downloads);
  const start = useStartDownload();
  const showModel = useLayout((s) => s.showModel);
  const showSection = useLayout((s) => s.showSection);
  const choice = model.choice;
  const installed = choice
    ? scan.data?.models.find((m) =>
        choice.option.files.every((f) =>
          m.files.some((mf) => mf.path === `${model.repo}/${f.path}`),
        ),
      )
    : undefined;
  const download = downloads.find(
    (d) => d.repo === model.repo && d.state.state !== "done",
  );
  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex min-w-0 flex-col">
        <span className="truncate font-semibold" title={model.name}>
          {model.name}
        </span>
        <span className="truncate font-mono text-muted-foreground text-xs">
          {model.repo}
        </span>
      </div>
      {installed ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => showModel(installed.id)}
        >
          In your library
        </Button>
      ) : download ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => showSection("downloads")}
        >
          Downloading
        </Button>
      ) : choice ? (
        <Button
          size="sm"
          disabled={start.isPending || model.info.gated}
          title={
            model.info.gated
              ? "Gated: needs a Hugging Face token, which is not supported yet."
              : undefined
          }
          onClick={() =>
            start.mutate({
              repo: model.repo,
              files: choice.option.files.map((f) => f.path),
            })
          }
        >
          <DownloadIcon />
          Download {formatBytes(choice.option.size)}
        </Button>
      ) : null}
      {start.error ? (
        <p role="alert" className="text-destructive text-xs">
          {start.error.message}
        </p>
      ) : null}
    </div>
  );
}
