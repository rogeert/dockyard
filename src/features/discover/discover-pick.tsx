import { DownloadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/domain/bytes";
import {
  formatContext,
  formatCount,
  formatParameters,
} from "@/domain/discover";
import type { DiscoverRowData } from "./discover-list";
import { FitPill } from "./fit-pill";
import { ModelCover } from "./model-cover";

/** "Our pick for your PC": the best recommended model that fits, with Get. */
export function PickBanner({
  row,
  summary,
  onGet,
  onChoose,
}: {
  row: DiscoverRowData;
  summary: string | null;
  onGet: (row: DiscoverRowData) => void;
  onChoose: (repo: string) => void;
}) {
  const facts = [
    row.parameters ? formatParameters(row.parameters).replace(" ", "") : null,
    row.context ? `${formatContext(row.context)} context` : null,
    row.licence,
    row.downloads !== null ? `${formatCount(row.downloads)} downloads` : null,
  ]
    .filter(Boolean)
    .join(", ");
  const canGet = row.getFiles !== null && row.size !== null;
  return (
    <section
      aria-label="Our pick for your PC"
      className="flex items-center gap-[18px] rounded-[14px] border border-primary bg-accent-soft p-3.5"
    >
      <ModelCover
        repo={row.repo}
        className="size-24 rounded-xl border-transparent bg-background/40"
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold text-accent-text text-xs">
          Our pick for your PC
        </span>
        <h2 className="truncate font-bold text-xl tracking-tight">
          {row.name}
        </h2>
        {summary ? (
          <p className="mt-0.5 line-clamp-2 text-[12.5px] text-foreground-2">
            {summary}
          </p>
        ) : null}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1">
          {row.fit ? <FitPill fit={row.fit} /> : null}
          <span className="text-muted-foreground text-xs">{facts}</span>
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        {canGet && row.size !== null ? (
          <Button className="h-9 px-4" onClick={() => onGet(row)}>
            <DownloadIcon />
            Get
            <span className="font-medium opacity-80">
              {formatBytes(row.size)}
            </span>
          </Button>
        ) : null}
        <Button
          variant="link"
          size="sm"
          className="h-6 px-0 text-accent-text text-xs"
          onClick={() => onChoose(row.repo)}
        >
          Choose size
        </Button>
      </div>
    </section>
  );
}
