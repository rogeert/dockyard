import {
  CheckCircle2Icon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  XIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { describeDownload } from "@/domain/download-view";
import type { DownloadInfo } from "@/domain/downloads";
import { useDownloadAction } from "@/queries/downloads";

type Kind = "pause" | "resume" | "cancel" | "clear";

/** One download in the compact list: name, progress and the actions that fit. */
export function DownloadRow({ download }: { download: DownloadInfo }) {
  const action = useDownloadAction();
  const view = describeDownload(download);
  const state = download.state.state;
  const run = (kind: Kind) => action.mutate({ id: download.id, action: kind });
  const done = state === "done";
  const failed = state === "failed";

  const buttons: ReactNode[] = [];
  if (state === "running" || state === "queued")
    buttons.push(
      <IconAction
        key="pause"
        label={`Pause ${view.file}`}
        onClick={() => run("pause")}
      >
        <PauseIcon />
      </IconAction>,
    );
  if (state === "paused" || state === "cancelled" || failed)
    buttons.push(
      <IconAction
        key="resume"
        label={`${failed ? "Retry" : "Resume"} ${view.file}`}
        onClick={() => run("resume")}
      >
        {failed ? <RotateCcwIcon /> : <PlayIcon />}
      </IconAction>,
    );
  const ending =
    state === "running" || state === "queued" || state === "paused";
  if (state !== "verifying")
    buttons.push(
      <IconAction
        key="close"
        label={`${ending ? "Cancel" : "Remove"} ${view.file}${ending ? "" : " from the list"}`}
        onClick={() => run(ending ? "cancel" : "clear")}
      >
        <XIcon />
      </IconAction>,
    );

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        {done ? (
          <CheckCircle2Icon className="size-4 shrink-0 text-success" />
        ) : null}
        <span
          className="min-w-0 flex-1 truncate font-medium font-mono text-xs"
          title={`${download.repo}/${download.file}`}
        >
          {view.file}
        </span>
        <span className="flex gap-0.5 text-foreground-2">{buttons}</span>
      </div>
      {done ? null : (
        <Progress
          value={view.percent}
          aria-label={`${view.file} ${view.percent}%`}
          className="gap-0 [&_[data-slot=progress-indicator]]:bg-primary [&_[data-slot=progress-track]]:h-1"
        />
      )}
      <div className="flex gap-2 text-muted-foreground text-xs">
        <span
          className={`min-w-0 flex-1 truncate tabular-nums ${failed ? "text-destructive" : ""}`}
          title={view.detail}
        >
          {action.error?.message ??
            (done ? `SHA-256 verified · ${view.detail}` : view.detail)}
        </span>
        {done ? null : <span className="tabular-nums">{view.status}</span>}
      </div>
    </div>
  );
}

function IconAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button variant="ghost" size="icon-xs" aria-label={label} onClick={onClick}>
      {children}
    </Button>
  );
}
