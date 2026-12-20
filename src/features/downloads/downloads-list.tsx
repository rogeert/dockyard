import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleXIcon,
  ClockIcon,
  DownloadIcon,
  type LucideIcon,
  PauseIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { createContext, type ReactNode, use } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  bulkAction,
  type DownloadActionKind,
  type DownloadIconKind,
  type DownloadTone,
  describeDownload,
  downloadsSummary,
  finishedIds,
  modelIdForDownload,
  queuedIds,
  queueLabel,
} from "@/domain/download-view";
import type { DownloadInfo } from "@/domain/downloads";
import {
  useDownloadAction,
  useMoveDownload,
  useStartDownloadNow,
} from "@/queries/downloads";
import { useModelScan } from "@/queries/models";
import { useSettings } from "@/queries/settings";
import { useDownloads } from "@/state/downloads";
import { useLayout } from "@/state/layout";

type ListContext = {
  downloads: DownloadInfo[];
  run: (id: number, kind: "pause" | "resume" | "cancel" | "clear") => void;
  /** Waiting downloads in line order. */
  queue: number[];
  move: (id: number, delta: number) => void;
  startNow: (id: number) => void;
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
  const mover = useMoveDownload();
  const starter = useStartDownloadNow();
  return (
    <ListState
      value={{
        downloads,
        run: (id, kind) => action.mutate({ id, action: kind }),
        queue: queuedIds(downloads),
        move: (id, delta) => mover.mutate({ id, delta }),
        startNow: (id) => starter.mutate(id),
        error: (action.error ?? mover.error ?? starter.error)?.message ?? null,
      }}
    >
      {children}
    </ListState>
  );
}

const BUTTON = "h-[34px] rounded-md px-3.5";

/** Title, the summary and the actions on every download at once. */
export function DownloadsHeader() {
  const { downloads, run } = useList();
  const bulk = bulkAction(downloads);
  const finished = finishedIds(downloads);
  return (
    <header className="flex items-center gap-2.5">
      <h1 className="font-extrabold text-3xl tracking-tight">Downloads</h1>
      <span className="text-muted-foreground">
        {downloadsSummary(downloads)}
      </span>
      <span className="flex-1" />
      {bulk ? (
        <Button
          variant="outline"
          className={BUTTON}
          onClick={() => {
            for (const id of bulk.ids) run(id, bulk.kind);
          }}
        >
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
    </header>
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

const TILE_TONES: Record<DownloadTone, string> = {
  default: "bg-pane text-accent-text",
  muted: "bg-pane text-muted-foreground",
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
        className="m-0 list-none overflow-hidden rounded-[10px] border bg-background p-0"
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
  const { run, queue, move, startNow } = useList();
  const scan = useModelScan();
  const view = describeDownload(download);
  const queued = download.state.state === "queued";
  const place = queue.indexOf(download.id);
  const status = queued ? queueLabel(download.queuePosition) : view.status;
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
        else useLayout.getState().showSection("models");
      }
    }
  };

  return (
    <li className="flex items-center gap-3.5 border-b px-4 py-3 last:border-b-0">
      <span
        aria-hidden="true"
        className={`inline-flex size-9 shrink-0 items-center justify-center rounded-lg ${TILE_TONES[view.tone]}`}
      >
        <Icon className="size-[18px]" strokeWidth={1.8} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-[5px]">
        <div className="flex items-baseline gap-2">
          <span className="truncate font-semibold">{view.name}</span>
          {view.quant ? (
            <span className="font-mono text-muted-foreground text-xs">
              {view.quant}
            </span>
          ) : null}
          <span className="flex-1" />
          <span
            className={`whitespace-nowrap text-[13px] tabular-nums ${TEXT_TONES[view.tone]}`}
          >
            {status}
          </span>
        </div>
        <Progress
          value={view.percent}
          aria-label={label}
          className={`gap-0 ${BAR_TONES[view.tone]} [&_[data-slot=progress-track]]:h-1.5`}
        />
        <div className="flex gap-2 text-muted-foreground text-xs">
          <span
            className="min-w-0 flex-1 truncate font-mono"
            title={`${download.repo}/${download.file}`}
          >
            {view.file}
          </span>
          <span
            className={`tabular-nums ${view.tone === "danger" ? "text-destructive" : ""}`}
          >
            {view.detail}
          </span>
        </div>
      </div>
      <div className="flex w-52 shrink-0 items-center justify-end gap-1.5">
        {queued ? (
          <>
            <MoveButton
              label={`Move ${label} up`}
              tip="Move up"
              disabled={place <= 0}
              onClick={() => move(download.id, -1)}
            >
              <ChevronUpIcon />
            </MoveButton>
            <MoveButton
              label={`Move ${label} down`}
              tip="Move down"
              disabled={place < 0 || place >= queue.length - 1}
              onClick={() => move(download.id, 1)}
            >
              <ChevronDownIcon />
            </MoveButton>
            <Button
              className="h-7 rounded-md px-2.5 text-xs"
              aria-label={`Start ${label} now`}
              onClick={() => startNow(download.id)}
            >
              Start now
            </Button>
          </>
        ) : null}
        {view.actions.map((kind) => (
          <Button
            key={kind}
            variant="outline"
            className="h-7 rounded-md px-2.5 text-xs"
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

function MoveButton({
  label,
  tip,
  disabled,
  onClick,
  children,
}: {
  label: string;
  tip: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  );
}

const ACTION_LABELS: Record<DownloadActionKind, string> = {
  pause: "Pause",
  resume: "Resume",
  retry: "Retry",
  cancel: "Cancel",
  remove: "Remove",
  open: "Open in Models",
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
      Paused and interrupted downloads keep their partial file and continue
      where they stopped, also after Dockyard restarts. Every file is checked
      against Hugging Face&rsquo;s SHA-256 before it appears in Models.
    </p>
  );
}

/** Shown when the list is empty. */
export function DownloadsEmpty() {
  const { downloads } = useList();
  if (downloads.length > 0) return null;
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
      <span className="inline-flex size-14 items-center justify-center rounded-[14px] bg-accent-soft text-accent-text">
        <DownloadIcon className="size-7" strokeWidth={1.6} aria-hidden="true" />
      </span>
      <h2 className="font-extrabold text-[21px] tracking-tight">
        Nothing downloading
      </h2>
      <p className="max-w-[46ch] text-muted-foreground leading-relaxed">
        Pick a model and a size in Discover. Progress, pauses and checksum
        results show up here.
      </p>
      <Button
        className={BUTTON}
        onClick={() => useLayout.getState().showSection("discover")}
      >
        Browse models
      </Button>
    </div>
  );
}
