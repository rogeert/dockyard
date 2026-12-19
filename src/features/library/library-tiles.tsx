import {
  AlertTriangleIcon,
  Loader2Icon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { UnavailableAction } from "@/components/unavailable-action";
import { formatBytes } from "@/domain/bytes";
import { describeDownload } from "@/domain/download-view";
import type { DownloadInfo } from "@/domain/downloads";
import {
  coverText,
  coverVariant,
  type PlayPlan,
  partialName,
} from "@/domain/library";
import type { ModelStatus } from "@/domain/model-status";
import {
  type LocalModel,
  modelQuant,
  modelTitle,
  type PartialFile,
} from "@/domain/models";

/** Height of a tile's cover; the play button is placed against it. */
const COVER = "h-[150px]";

/** Quiet line art behind the name, one of four, stable per model. */
function Pattern({ variant }: { variant: 0 | 1 | 2 | 3 }) {
  const stroke = "stroke-current opacity-25";
  switch (variant) {
    case 0:
      return (
        <svg
          width="130"
          height="130"
          viewBox="0 0 150 150"
          fill="none"
          strokeWidth="1.5"
          className={`absolute -top-9 -right-9 ${stroke}`}
          aria-hidden="true"
        >
          <circle cx="75" cy="75" r="30" />
          <circle cx="75" cy="75" r="48" />
          <circle cx="75" cy="75" r="66" />
        </svg>
      );
    case 1:
      return (
        <svg
          width="130"
          height="100"
          viewBox="0 0 160 120"
          fill="none"
          strokeWidth="1.5"
          className={`absolute top-0 right-0 ${stroke}`}
          aria-hidden="true"
        >
          <path d="M40 0l120 120M70 0l90 90M100 0l60 60M130 0l30 30" />
        </svg>
      );
    case 2:
      return (
        <svg
          width="100"
          height="70"
          viewBox="0 0 120 90"
          className="absolute top-3 right-3 fill-current opacity-25"
          aria-hidden="true"
        >
          {[
            [10, 10],
            [40, 10],
            [70, 10],
            [100, 10],
            [40, 40],
            [70, 40],
            [100, 40],
            [70, 70],
            [100, 70],
          ].map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="3" />
          ))}
        </svg>
      );
    case 3:
      return (
        <svg
          width="140"
          height="80"
          viewBox="0 0 170 100"
          fill="none"
          strokeWidth="1.5"
          className={`absolute top-2.5 right-0 ${stroke}`}
          aria-hidden="true"
        >
          <path d="M0 12h170M30 32h140M60 52h110M90 72h80" />
        </svg>
      );
  }
}

/** The tile's picture: a pattern, the name and the size, on a quiet surface. */
export function ModelCover({
  model,
  held,
  className,
}: {
  model: LocalModel;
  held: boolean;
  className?: string;
}) {
  const { main, sub } = coverText(model);
  return (
    <span
      className={`relative block overflow-hidden rounded-xl ${held ? "bg-accent-soft text-accent-text" : "border border-cover-line bg-cover text-foreground"} ${className ?? ""}`}
    >
      <Pattern variant={coverVariant(model.id)} />
      <span className="absolute bottom-3 left-3.5 max-w-[calc(100%-70px)]">
        <span className="line-clamp-2 break-words font-bold text-[21px] leading-none tracking-tight">
          {main}
        </span>
        {sub ? (
          <span className="mt-1 block truncate font-medium text-[13px]">
            {sub}
          </span>
        ) : null}
      </span>
    </span>
  );
}

/** A small cover for the inspector. */
export function ModelCoverSmall({
  model,
  held,
}: {
  model: LocalModel;
  held: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={`relative block size-14 shrink-0 overflow-hidden rounded-[10px] ${held ? "bg-accent-soft text-accent-text" : "border border-cover-line bg-cover text-foreground"}`}
    >
      <span className="absolute inset-0 scale-[0.55] origin-top-right">
        <Pattern variant={coverVariant(model.id)} />
      </span>
    </span>
  );
}

const ROUND = "size-9 rounded-full";

/** The big round button on a tile: serve, load, stop or unload. */
export function PlayButton({
  plan,
  onRun,
  tabbable,
  className,
}: {
  plan: PlayPlan;
  onRun: () => void;
  /** Only the picked tile's button is a tab stop; arrows move between tiles. */
  tabbable: boolean;
  className?: string;
}) {
  const tab = tabbable ? 0 : -1;
  switch (plan.kind) {
    case "blocked":
      return (
        <UnavailableAction
          reason={plan.reason}
          size="icon"
          className={`${ROUND} ${className ?? ""}`}
        >
          <PlayIcon className="fill-current" />
        </UnavailableAction>
      );
    case "busy":
      return (
        <Button
          size="icon"
          variant="outline"
          disabled
          aria-label={plan.label}
          className={`${ROUND} ${className ?? ""}`}
        >
          <Loader2Icon className="animate-spin motion-reduce:animate-none" />
        </Button>
      );
    case "stop":
      return (
        <Button
          size="icon"
          tabIndex={tab}
          aria-label={plan.label}
          title={plan.label}
          onClick={onRun}
          className={`${ROUND} ${className ?? ""}`}
        >
          <SquareIcon className="size-3 fill-current" />
        </Button>
      );
    case "play":
      return (
        <Button
          size="icon"
          variant="outline"
          tabIndex={tab}
          aria-label={plan.label}
          title={plan.label}
          onClick={onRun}
          className={`${ROUND} bg-card text-primary ${className ?? ""}`}
        >
          <PlayIcon className="fill-current" />
        </Button>
      );
  }
}

function Bars() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="currentColor"
      aria-hidden="true"
    >
      <rect x="0" y="5" width="2.5" height="7" rx="1" />
      <rect x="4.5" y="1" width="2.5" height="11" rx="1" />
      <rect x="9" y="3.5" width="2.5" height="8.5" rx="1" />
    </svg>
  );
}

function TileStatus({
  model,
  state,
}: {
  model: LocalModel;
  state: ModelStatus;
}) {
  const quant = modelQuant(model);
  switch (state.kind) {
    case "loaded":
      return (
        <span className="flex items-center gap-1.5 font-semibold text-primary text-xs">
          <Bars />
          {state.gpuMemory === null
            ? "Loaded"
            : `Loaded, ${formatBytes(state.gpuMemory)}`}
        </span>
      );
    case "loading":
      return (
        <span className="flex items-center gap-1.5 font-semibold text-warning text-xs">
          <Loader2Icon className="size-3 animate-spin motion-reduce:animate-none" />
          Loading…
        </span>
      );
    case "asleep":
      return (
        <span className="font-semibold text-warning text-xs">
          Asleep, still in memory
        </span>
      );
    case "incomplete":
      return (
        <span className="flex items-center gap-1.5 font-semibold text-warning text-xs">
          <AlertTriangleIcon className="size-3" />
          {model.shardTotal
            ? `${model.files.length} of ${model.shardTotal} parts`
            : "Missing parts"}
        </span>
      );
    case "unreadable":
      return (
        <span className="flex items-center gap-1.5 font-semibold text-warning text-xs">
          <AlertTriangleIcon className="size-3" />
          Unreadable header
        </span>
      );
    case "idle":
      return (
        <span className="truncate text-muted-foreground text-xs">
          {formatBytes(model.size)}
          {quant ? `, ${quant}` : ""}
        </span>
      );
  }
}

/** One model: pick it to inspect it, press the round button to use it. */
export function ModelTile({
  model,
  state,
  plan,
  alias,
  selected,
  held,
  onSelect,
  onRun,
}: {
  model: LocalModel;
  state: ModelStatus;
  plan: PlayPlan;
  alias: string;
  selected: boolean;
  held: boolean;
  onSelect: () => void;
  onRun: () => void;
}) {
  return (
    <div
      data-model-id={model.id}
      className="relative p-1 [contain-intrinsic-size:auto_226px] [content-visibility:auto]"
    >
      <button
        type="button"
        aria-pressed={selected}
        tabIndex={selected ? 0 : -1}
        onClick={onSelect}
        className="group flex w-full flex-col gap-1 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <ModelCover
          model={model}
          held={held}
          className={`${COVER} w-full ${held ? `${selected ? "ring-[3px]" : "ring-2"} ring-primary ring-inset` : selected ? "border-foreground-2" : ""}`}
        />
        <span className="mt-1 truncate font-semibold text-[13.5px]">
          {modelTitle(model)}
        </span>
        <TileStatus model={model} state={state} />
        <span
          className="truncate font-mono text-[11.5px] text-muted-foreground"
          title={alias}
        >
          {alias}
        </span>
      </button>
      <PlayButton
        plan={plan}
        onRun={onRun}
        tabbable={selected}
        className="absolute top-[110px] right-[18px]"
      />
    </div>
  );
}

function Ring({ percent, label }: { percent: number; label: string }) {
  const circumference = 2 * Math.PI * 30;
  return (
    <svg
      width="64"
      height="64"
      viewBox="0 0 72 72"
      role="img"
      aria-label={label}
    >
      <circle
        cx="36"
        cy="36"
        r="30"
        fill="none"
        strokeWidth="5"
        className="stroke-border"
      />
      <circle
        cx="36"
        cy="36"
        r="30"
        fill="none"
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray={`${(circumference * percent) / 100} ${circumference}`}
        transform="rotate(-90 36 36)"
        className="stroke-primary"
      />
      <text
        x="36"
        y="41"
        textAnchor="middle"
        fontSize="15"
        fontWeight="600"
        className="fill-foreground"
      >
        {percent}%
      </text>
    </svg>
  );
}

function TileIconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant="outline"
      size="icon-sm"
      className="rounded-full bg-card"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

const DASHED =
  "relative flex items-center justify-center overflow-hidden rounded-xl border-[1.5px] border-line-strong border-dashed";

/** A download in progress, where the finished model will appear. */
export function DownloadTile({
  download,
  onAction,
}: {
  download: DownloadInfo;
  onAction: (action: "pause" | "resume" | "cancel" | "clear") => void;
}) {
  const view = describeDownload(download);
  const state = download.state.state;
  const stoppable = state === "running" || state === "queued";
  const resumable =
    state === "paused" || state === "cancelled" || state === "failed";
  const ending = stoppable || state === "paused";
  return (
    <div className="p-1">
      <div className={`${DASHED} ${COVER}`}>
        {state === "failed" ? (
          <AlertTriangleIcon
            className="size-8 text-destructive"
            aria-hidden="true"
          />
        ) : (
          <Ring
            percent={view.percent}
            label={`${view.percent} percent downloaded`}
          />
        )}
        <span className="absolute top-2 right-2 flex gap-1">
          {stoppable ? (
            <TileIconButton
              label={`Pause ${view.file}`}
              onClick={() => onAction("pause")}
            >
              <PauseIcon />
            </TileIconButton>
          ) : null}
          {resumable ? (
            <TileIconButton
              label={`${state === "failed" ? "Retry" : "Resume"} ${view.file}`}
              onClick={() => onAction("resume")}
            >
              {state === "failed" ? <RotateCcwIcon /> : <PlayIcon />}
            </TileIconButton>
          ) : null}
          {state === "verifying" ? null : (
            <TileIconButton
              label={`${ending ? "Cancel" : "Remove"} ${view.file}${ending ? "" : " from the list"}`}
              onClick={() => onAction(ending ? "cancel" : "clear")}
            >
              <XIcon />
            </TileIconButton>
          )}
        </span>
      </div>
      <div className="mt-2 flex flex-col gap-1">
        <span
          className="truncate font-semibold text-[13.5px]"
          title={view.file}
        >
          {view.name}
          {view.quant ? (
            <span className="font-mono font-normal text-muted-foreground text-xs">
              {" "}
              {view.quant}
            </span>
          ) : null}
        </span>
        <span
          className={`truncate text-xs tabular-nums ${state === "failed" ? "text-destructive" : "text-muted-foreground"}`}
          title={view.detail}
        >
          {state === "running" || state === "verifying"
            ? view.detail
            : `${view.status}. ${view.detail}`}
        </span>
      </div>
    </div>
  );
}

/** A half-finished file in the models folder, with Resume and Discard. */
export function PartialTile({
  partial,
  resuming,
  onResume,
  onDiscard,
}: {
  partial: PartialFile;
  resuming: boolean;
  onResume: () => void;
  onDiscard: () => void;
}) {
  const name = partialName(partial);
  return (
    <div className="p-1 [contain-intrinsic-size:auto_226px] [content-visibility:auto]">
      <div className={`${DASHED} ${COVER} flex-col gap-3 px-3`}>
        <span className="text-center text-muted-foreground text-xs">
          Download stopped at {formatBytes(partial.size)}
        </span>
        <span className="flex gap-2">
          <Button size="sm" onClick={onResume} disabled={resuming}>
            Resume
          </Button>
          <Button size="sm" variant="outline" onClick={onDiscard}>
            Discard
          </Button>
        </span>
      </div>
      <div className="mt-2 flex flex-col gap-1">
        <span className="truncate font-mono text-xs" title={partial.path}>
          {name}
        </span>
        <span className="text-muted-foreground text-xs">Incomplete</span>
      </div>
    </div>
  );
}
