import { PauseIcon, PlayIcon, RotateCcwIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatBytes } from "@/domain/bytes";
import { type DownloadInfo, receivedBytes, timeLeft } from "@/domain/downloads";
import { useDownloadAction } from "@/queries/downloads";

function describe(download: DownloadInfo): { text: string; tone: string } {
  const { state } = download;
  switch (state.state) {
    case "queued":
      return { text: "Waiting for a free slot", tone: "text-muted-foreground" };
    case "running": {
      const speed =
        state.bytesPerSecond > 0
          ? `${formatBytes(state.bytesPerSecond)}/s`
          : "Starting";
      const left = timeLeft(download);
      return {
        text: left ? `${speed}, ${left}` : speed,
        tone: "text-muted-foreground",
      };
    }
    case "paused":
      return { text: "Paused", tone: "text-muted-foreground" };
    case "verifying":
      return { text: "Checking the SHA-256", tone: "text-muted-foreground" };
    case "done":
      return { text: "Downloaded and verified", tone: "text-muted-foreground" };
    case "failed":
      return { text: state.message, tone: "text-destructive" };
    case "cancelled":
      return {
        text: "Cancelled. The partial file is kept so you can resume.",
        tone: "text-muted-foreground",
      };
  }
}

/** One download with its progress and the actions that fit its state. */
export function DownloadRow({ download }: { download: DownloadInfo }) {
  const action = useDownloadAction();
  const received = receivedBytes(download.state, download.total);
  const percent =
    download.total > 0 ? Math.round((received / download.total) * 100) : 0;
  const { text, tone } = describe(download);
  const run = (kind: "pause" | "resume" | "cancel" | "clear") =>
    action.mutate({ id: download.id, action: kind });
  const state = download.state.state;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span
          className="min-w-0 flex-1 truncate font-medium text-sm"
          title={`${download.repo}/${download.file}`}
        >
          {download.file}
        </span>
        <span className="text-muted-foreground text-xs tabular-nums">
          {formatBytes(received)} of {formatBytes(download.total)}
        </span>
        {state === "running" || state === "queued" ? (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Pause ${download.file}`}
            onClick={() => run("pause")}
          >
            <PauseIcon />
          </Button>
        ) : null}
        {state === "paused" || state === "failed" || state === "cancelled" ? (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Resume ${download.file}`}
            onClick={() => run("resume")}
          >
            {state === "failed" ? <RotateCcwIcon /> : <PlayIcon />}
          </Button>
        ) : null}
        {state === "running" || state === "queued" || state === "paused" ? (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Cancel ${download.file}`}
            onClick={() => run("cancel")}
          >
            <XIcon />
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Remove ${download.file} from the list`}
            onClick={() => run("clear")}
          >
            <XIcon />
          </Button>
        )}
      </div>
      <Progress value={percent} aria-label={`${download.file} ${percent}%`} />
      <span className={`truncate text-xs ${tone}`}>
        {action.error?.message ?? text}
      </span>
    </div>
  );
}
