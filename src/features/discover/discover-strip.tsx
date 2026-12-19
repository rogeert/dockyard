import { PauseIcon, PlayIcon, RotateCcwIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { describeDownload } from "@/domain/download-view";
import { type DownloadInfo, isActive } from "@/domain/downloads";
import { useDownloadAction } from "@/queries/downloads";
import { useDownloads } from "@/state/downloads";
import { useLayout } from "@/state/layout";

const STAGE: Record<DownloadInfo["state"]["state"], string> = {
  queued: "Waiting",
  running: "Downloading",
  paused: "Paused",
  verifying: "Checking",
  done: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
};

function StripRow({ download }: { download: DownloadInfo }) {
  const action = useDownloadAction();
  const view = describeDownload(download);
  const state = download.state.state;
  const run = (kind: "pause" | "resume" | "cancel") =>
    action.mutate({ id: download.id, action: kind });
  const resumable = state === "paused" || state === "failed";
  return (
    <div className="flex h-[42px] items-center gap-3 rounded-[10px] border bg-card pr-1.5 pl-3">
      <span className="font-semibold text-[11.5px] text-muted-foreground">
        {STAGE[state]}
      </span>
      <span className="max-w-[40%] truncate font-semibold text-[12.5px]">
        {view.name}
      </span>
      {view.quant ? (
        <span className="font-mono text-[11.5px] text-muted-foreground">
          {view.quant}
        </span>
      ) : null}
      <Progress
        value={view.percent}
        aria-label={`${view.name} ${view.percent}%`}
        className="min-w-16 flex-1 gap-0 [&_[data-slot=progress-indicator]]:bg-primary [&_[data-slot=progress-track]]:h-[5px]"
      />
      <span
        className="max-w-[45%] truncate text-muted-foreground text-xs tabular-nums"
        title={view.detail}
      >
        {action.error?.message ?? view.detail}
      </span>
      {state === "running" || state === "queued" ? (
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-xs"
          onClick={() => run("pause")}
        >
          <PauseIcon />
          Pause
        </Button>
      ) : null}
      {resumable ? (
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-xs"
          onClick={() => run("resume")}
        >
          {state === "failed" ? <RotateCcwIcon /> : <PlayIcon />}
          {state === "failed" ? "Retry" : "Resume"}
        </Button>
      ) : null}
      {state === "verifying" ? null : (
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-foreground-2 text-xs"
          onClick={() => run("cancel")}
        >
          <XIcon />
          Cancel
        </Button>
      )}
    </div>
  );
}

/** Downloads in progress, along the bottom of Discover with Pause and Cancel. */
export function DownloadsStrip() {
  const downloads = useDownloads((s) => s.downloads);
  const showSection = useLayout((s) => s.showSection);
  const active = downloads.filter(
    (d) =>
      isActive(d.state) ||
      d.state.state === "paused" ||
      d.state.state === "failed",
  );
  if (active.length === 0) return null;
  const shown = active.slice(0, 2);
  const more = active.length - shown.length;
  return (
    <section aria-label="Downloads" className="flex flex-col gap-1.5">
      {shown.map((download) => (
        <StripRow key={download.id} download={download} />
      ))}
      {more > 0 ? (
        <Button
          variant="link"
          size="sm"
          className="h-6 self-start px-0 text-accent-text text-xs"
          onClick={() => showSection("downloads")}
        >
          {more} more in Downloads
        </Button>
      ) : null}
    </section>
  );
}
