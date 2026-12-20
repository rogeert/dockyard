import { ArrowUpCircleIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/domain/bytes";
import { formatUpdateDate, updateFor } from "@/domain/model-updates";
import { formatAge, type LocalModel } from "@/domain/models";
import {
  useDownloadModelUpdate,
  useIgnoreModelUpdate,
  useModelUpdates,
} from "@/queries/model-updates";
import { useLayout } from "@/state/layout";

/**
 * Says a newer copy of this model is on Hugging Face. Shows nothing when
 * there is no update, while the check is loading, or if it failed: a failed
 * check is not news about this model.
 */
export function ModelUpdateBanner({ model }: { model: LocalModel }) {
  const updates = useModelUpdates();
  const ignore = useIgnoreModelUpdate();
  const download = useDownloadModelUpdate();
  const showSection = useLayout((s) => s.showSection);
  const update = updateFor(updates.data, model.id);

  if (download.isSuccess) {
    return (
      <div
        role="status"
        className="flex items-center gap-3 rounded-[10px] border bg-accent-soft px-3.5 py-2.5 text-sm"
      >
        <span className="min-w-0 flex-1">
          The update is downloading. It replaces your copy once it is verified.
        </span>
        <Button
          variant="outline"
          size="sm"
          className="h-7"
          onClick={() => showSection("downloads")}
        >
          Open Downloads
        </Button>
      </div>
    );
  }
  if (!update) return null;

  const date = formatUpdateDate(update.lastModified);
  const busy = ignore.isPending || download.isPending;
  const error = download.error ?? ignore.error;
  return (
    <div
      role="status"
      className="flex flex-col gap-2 rounded-[10px] border bg-accent-soft px-3.5 py-3"
    >
      <div className="flex items-center gap-3">
        <ArrowUpCircleIcon className="size-[18px] shrink-0 text-accent-text" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <strong className="font-semibold text-sm">
            A newer version is on Hugging Face
          </strong>
          <span className="text-muted-foreground text-xs leading-snug">
            {update.repo}
            {date ? ` updated this on ${date}` : " has a newer file"}. Yours is
            from {formatAge(model.modified, Date.now())}. The update is{" "}
            {formatBytes(update.totalSize)} and replaces your copy once it is
            verified.
          </span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="h-7"
          disabled={busy}
          onClick={() => ignore.mutate(model.id)}
        >
          Ignore this version
        </Button>
        <Button
          size="sm"
          className="h-7"
          disabled={busy}
          onClick={() => download.mutate(model.id)}
        >
          {download.isPending ? "Starting…" : "Download update"}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-destructive text-xs">
          {error.message}
        </p>
      ) : null}
    </div>
  );
}
