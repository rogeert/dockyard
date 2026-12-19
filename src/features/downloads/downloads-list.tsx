import {
  CheckIcon,
  CircleXIcon,
  ClockIcon,
  DownloadIcon,
  type LucideIcon,
  PauseIcon,
  PlayIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { createContext, type ReactNode, use } from "react";
import { Shortcut } from "@/components/shortcut";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  bulkAction,
  type DownloadActionKind,
  type DownloadIconKind,
  type DownloadTone,
  describeDownload,
  downloadsSummary,
  finishedIds,
  modelIdForDownload,
} from "@/domain/download-view";
import type { DownloadInfo } from "@/domain/downloads";
import { SHORTCUTS } from "@/domain/shortcuts";
import { AppShellToolbar } from "@/features/shell/app-shell";
import { useDownloadAction } from "@/queries/downloads";
import { useModelScan } from "@/queries/models";
import { useSettings } from "@/queries/settings";
import { useDownloads } from "@/state/downloads";
import { useLayout } from "@/state/layout";

type ListContext = {
  downloads: DownloadInfo[];
  run: (id: number, kind: "pause" | "resume" | "cancel" | "clear") => void;
  error: string | null;
};

const ListState = createContext<ListContext | null>(null);

function useList(): ListContext {
  const context = use(ListState);
  if (!context)
    throw new Error("Downloads parts must be inside <DownloadsList>.");
  return context;
}

/** Owns the live list and the actions; the caller arranges the parts. */
export function DownloadsList({ children }: { children: ReactNode }) {
  const downloads = useDownloads((s) => s.downloads);
  const action = useDownloadAction();
  return (
    <ListState
      value={{
        downloads,
        run: (id, kind) => action.mutate({ id, action: kind }),
        error: action.error?.message ?? null,
      }}
    >
      {children}
    </ListState>
  );
}

const BUTTON = "h-8 rounded-lg px-3";

/** The page toolbar: the summary and the actions on every download at once. */
export function DownloadsToolbar() {
  const { downloads, run } = useList();
  const bulk = bulkAction(downloads);
  const finished = finishedIds(downloads);
  return (
    <AppShellToolbar title="Downloads" note={downloadsSummary(downloads)}>
      {bulk ? (
        <Button
          variant="outline"
          className={BUTTON}
          onClick={() => {
            for (const id of bulk.ids) run(id, bulk.kind);
          }}
        >
          {bulk.kind === "pause" ? <PauseIcon /> : <PlayIcon />}
          {bulk.kind === "pause" ? "Pause all" : "Resume all"}
        </Button>
      ) : null}
      {finished.length > 0 ? (
        <Button
          variant="outline"
          className={BUTTON}
          onClick={() => {
            for (const id of finished) run(id, "clear");
          }}
        >
          Clear finished
        </Button>
      ) : null}
    </AppShellToolbar>
  );
}

const ICONS: Record<DownloadIconKind, LucideIcon> = {
  download: DownloadIcon,
  pause: PauseIcon,
  waiting: ClockIcon,
  verifying: ShieldCheckIcon,
  failed: CircleXIcon,
  done: CheckIcon,
};

const TEXT_TONES: Record<DownloadTone, string> = {
  default: "text-foreground",
  muted: "text-muted-foreground",
  warning: "text-warning",
  danger: "text-destructive",
  success: "text-success",
};

const PILL_TONES: Record<DownloadTone, string> = {
  default: "bg-accent-soft text-accent-text",
  muted: "bg-rail text-foreground-2",
  warning: "bg-warning-soft text-warning",
  danger: "bg-destructive-soft text-destructive",
  success: "bg-success-soft text-success",
};

const BAR_TONES: Record<DownloadTone, string> = {
  default: "[&_[data-slot=progress-indicator]]:bg-primary",
  muted: "[&_[data-slot=progress-indicator]]:bg-line-strong",
  warning: "[&_[data-slot=progress-indicator]]:bg-warning",
  danger: "[&_[data-slot=progress-indicator]]:bg-destructive",
  success: "[&_[data-slot=progress-indicator]]:bg-success",
};

/** Every download, one row each. */
export function DownloadsCard() {
  const { downloads, error } = useList();
  if (downloads.length === 0) return null;
  return (
    <>
      <ul
        aria-label="Downloads"
        className="m-0 flex list-none flex-col gap-2 p-0"
      >
        {downloads.map((download) => (
          <DownloadItem key={download.id} download={download} />
        ))}
      </ul>
      {error ? (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
    </>
  );
}

function DownloadItem({ download }: { download: DownloadInfo }) {
  const { run } = useList();
  const scan = useModelScan();
  const view = describeDownload(download);
  const Icon = ICONS[view.icon];
  const label = `${view.name}${view.quant ? ` ${view.quant}` : ""}`;

  const act = (kind: DownloadActionKind) => {
    switch (kind) {
      case "pause":
      case "resume":
      case "cancel":
        return run(download.id, kind);
      case "retry":
        return run(download.id, "resume");
      case "remove":
        return run(download.id, "clear");
      case "open": {
        const id = modelIdForDownload(scan.data?.models ?? [], download);
        // Fall back to the list when the scan has not caught up yet.
        if (id) useLayout.getState().showModel(id);
        else useLayout.getState().showSection("library");
      }
    }
  };

  const done = download.state.state === "done";
  return (
    <li className="flex items-center gap-3.5 rounded-xl border bg-card px-4 py-3.5">
      <Icon
        aria-hidden="true"
        className={`size-[18px] shrink-0 ${TEXT_TONES[view.tone]}`}
        strokeWidth={1.75}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <span
            className="truncate font-medium font-mono text-xs"
            title={`${download.repo}/${download.file}`}
          >
            {view.name}
            {view.quant ? `-${view.quant}` : ""}
          </span>
          <span
            className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 font-medium text-[11.5px] tabular-nums ${PILL_TONES[view.tone]}`}
          >
            {done ? "SHA-256 verified" : view.status}
          </span>
        </div>
        {done ? null : (
          <Progress
            value={view.percent}
            aria-label={label}
            className={`gap-0 ${BAR_TONES[view.tone]} [&_[data-slot=progress-track]]:h-1.5`}
          />
        )}
        <div className="flex gap-2 text-muted-foreground text-xs">
          <span
            className="min-w-0 flex-1 truncate font-mono"
            title={`${download.repo}/${download.file}`}
          >
            {view.file}
          </span>
          <span
            className={`truncate tabular-nums ${view.tone === "danger" ? "text-destructive" : ""}`}
            title={view.detail}
          >
            {view.detail}
          </span>
        </div>
      </div>
      <div className="flex shrink-0 justify-end gap-1.5">
        {view.actions.map((kind) => (
          <Button
            key={kind}
            variant="outline"
            className="h-8 rounded-lg px-3"
            aria-label={`${ACTION_LABELS[kind]} ${label}`}
            onClick={() => act(kind)}
          >
            {ACTION_LABELS[kind]}
          </Button>
        ))}
      </div>
    </li>
  );
}

const ACTION_LABELS: Record<DownloadActionKind, string> = {
  pause: "Pause",
  resume: "Resume",
  retry: "Retry",
  cancel: "Cancel",
  remove: "Remove",
  open: "Open in Library",
};

/** Where files go and how they are checked. */
export function DownloadsFootnote() {
  const { downloads } = useList();
  const settings = useSettings();
  if (downloads.length === 0) return null;
  const dir = settings.data?.modelsDir;
  return (
    <p className="text-muted-foreground text-xs">
      Files go to{" "}
      {dir ? <span className="font-mono">{dir}</span> : "your models folder"}.
      Paused downloads pick up where they stopped, even after Dockyard restarts.
      Every file is checked against its SHA-256 from Hugging Face before it
      appears in your Library.
    </p>
  );
}

/** Shown when the list is empty. */
export function DownloadsEmpty() {
  const { downloads } = useList();
  if (downloads.length > 0) return null;
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-center">
      <DownloadIcon
        className="size-6 text-muted-foreground"
        strokeWidth={1.5}
        aria-hidden="true"
      />
      <h2 className="font-bold text-base">Nothing downloading</h2>
      <p className="max-w-[46ch] text-muted-foreground leading-relaxed">
        Pick a model and a size in Discover. Progress, pauses and checksum
        results show up here.
      </p>
      <Button
        className={BUTTON}
        onClick={() => useLayout.getState().showSection("discover")}
      >
        Browse models
        <Shortcut keys={SHORTCUTS.discover} />
      </Button>
    </div>
  );
}
