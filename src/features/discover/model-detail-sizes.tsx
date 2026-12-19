import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/domain/bytes";
import { formatUpdated, qualityPips } from "@/domain/discover";
import { cn } from "@/lib/utils";
import { FitPill } from "./fit-pill";
import { useModelDetail } from "./model-detail";

const COLUMNS =
  "grid grid-cols-[22px_minmax(0,1fr)_72px_92px_84px] items-center gap-x-2 px-2.5";

function Pips({ label }: { label: string }) {
  const filled = qualityPips(label);
  return (
    <span
      role="img"
      aria-label={`Quality ${filled} of 5`}
      className="flex gap-[3px]"
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <span
          key={n}
          className={cn(
            "h-1 w-3",
            n <= filled ? "bg-primary" : "bg-line-strong",
          )}
        />
      ))}
    </span>
  );
}

/** The size table: one radio row per file or shard set. */
export function ModelDetailSizes() {
  const d = useModelDetail();
  const { pc } = d;
  const where = pc
    ? pc.gpuName && pc.gpuTotal !== null
      ? `Estimates for your ${pc.gpuName} ${formatBytes(pc.gpuTotal)} and ${formatBytes(pc.hardware.ramFree)} free RAM`
      : `Unknown GPU. Judged by ${formatBytes(pc.hardware.ramFree)} free RAM only`
    : null;

  return (
    <section
      className="flex flex-col gap-1.5 border-b px-5 py-3.5"
      aria-label="Size"
    >
      <div className="flex flex-wrap items-baseline gap-x-2.5">
        <h3 className="font-semibold text-[12.5px]">Size</h3>
        <span className="text-muted-foreground text-xs">
          Use arrow keys to choose
        </span>
        {where ? (
          <span className="ml-auto text-muted-foreground text-xs">{where}</span>
        ) : null}
      </div>
      {d.loading && !d.error ? (
        <div aria-busy="true" className="flex flex-col gap-2">
          <span className="sr-only">Loading sizes</span>
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : d.error ? (
        <div role="alert" className="flex items-center gap-3 text-sm">
          <span className="flex-1 text-destructive">{d.error}</span>
          <Button variant="outline" size="sm" onClick={d.retry}>
            <RefreshCwIcon />
            Try again
          </Button>
        </div>
      ) : d.choices.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          This repository has no GGUF files Dockyard can verify.
        </p>
      ) : (
        <div>
          <div
            aria-hidden="true"
            className={cn(COLUMNS, "h-[26px] text-muted-foreground text-xs")}
          >
            <span />
            <span>Quant</span>
            <span className="text-right">Size</span>
            <span className="pl-5">Quality</span>
            <span>Fit</span>
          </div>
          <RadioGroup
            aria-label="Size"
            value={d.choice?.option.key ?? ""}
            onValueChange={(value) => {
              if (typeof value === "string") d.pick(value);
            }}
            className="gap-0"
          >
            {d.choices.map((c) => (
              // biome-ignore lint/a11y/noLabelWithoutControl: the radio inside is the control.
              <label
                key={c.option.key}
                className={cn(
                  COLUMNS,
                  "min-h-[34px] cursor-pointer rounded-md border border-transparent border-t-border py-1.5 first:border-t-transparent has-focus-visible:ring-2 has-focus-visible:ring-ring has-data-checked:border-primary has-data-checked:bg-background",
                  !c.option.complete && "cursor-not-allowed opacity-60",
                )}
              >
                <RadioGroupItem
                  value={c.option.key}
                  disabled={!c.option.complete}
                />
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                  <span
                    className="truncate font-medium font-mono text-xs"
                    title={c.option.label}
                  >
                    {c.option.label}
                  </span>
                  {c.option.key === d.best?.option.key ? (
                    <span className="text-muted-foreground text-xs">
                      recommended
                    </span>
                  ) : null}
                  {d.isInstalled(c) ? (
                    <span className="text-success text-xs">
                      In your library
                    </span>
                  ) : null}
                  {!c.option.complete ? (
                    <span className="text-muted-foreground text-xs">
                      Parts missing on Hugging Face
                    </span>
                  ) : c.option.files.length > 1 ? (
                    <span className="text-muted-foreground text-xs">
                      {c.option.files.length} parts
                    </span>
                  ) : null}
                </span>
                <span className="text-right font-mono text-xs tabular-nums">
                  {formatBytes(c.option.size)}
                </span>
                <span className="pl-5">
                  <Pips label={c.option.label} />
                </span>
                <FitPill fit={c.fit} className="w-fit" />
              </label>
            ))}
          </RadioGroup>
        </div>
      )}
    </section>
  );
}

/** The files the picked size downloads, with their checksums. */
export function ModelDetailFiles() {
  const d = useModelDetail();
  if (!d.choice) return null;
  const updated = d.info?.about.lastModified
    ? formatUpdated(d.info.about.lastModified, Date.now())
    : null;
  return (
    <section className="flex flex-col gap-2 px-5 py-3.5" aria-label="Files">
      <div className="flex items-baseline">
        <h3 className="font-semibold text-[12.5px]">
          {d.choice.option.files.length > 1 ? "Files" : "File"}
        </h3>
        {updated ? (
          <span className="ml-auto text-muted-foreground text-xs">
            updated {updated}
          </span>
        ) : null}
      </div>
      <ul className="flex flex-col gap-1.5">
        {d.choice.option.files.map((file) => (
          <li
            key={file.path}
            className="flex flex-col gap-0.5 rounded-lg border bg-background px-3 py-2"
          >
            <div className="flex items-baseline gap-2.5">
              <span
                className="min-w-0 flex-1 truncate font-mono text-xs"
                title={file.path}
              >
                {file.path}
              </span>
              <span className="font-mono text-muted-foreground text-xs tabular-nums">
                {formatBytes(file.size)}
              </span>
            </div>
            <span
              className="truncate font-mono text-[11px] text-muted-foreground"
              title={file.sha256}
            >
              {file.sha256
                ? `SHA-256 ${file.sha256.slice(0, 6)}…${file.sha256.slice(-6)} · checked after download`
                : "No checksum from Hugging Face · unverified"}
            </span>
          </li>
        ))}
        {d.info?.about.hasProjector ? (
          <li className="flex items-center gap-2.5 rounded-lg border border-dashed px-3 py-2 text-muted-foreground text-xs">
            <span className="min-w-0 flex-1 truncate font-mono">
              Vision projector (mmproj)
            </span>
            <span>Not downloaded: images will not work</span>
          </li>
        ) : null}
      </ul>
    </section>
  );
}
