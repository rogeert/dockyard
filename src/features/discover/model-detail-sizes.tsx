import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/domain/bytes";
import { FIT_LABELS, type Fit, qualityPips } from "@/domain/discover";
import { cn } from "@/lib/utils";
import { useModelDetail } from "./model-detail";

const FIT_TONE: Record<Fit, string> = {
  gpu: "text-success",
  split: "text-warning",
  ram: "text-warning",
  none: "text-destructive",
};

const COLUMNS =
  "grid grid-cols-[16px_minmax(0,1fr)_72px_64px_88px] items-center gap-3 px-3.5";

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
            "h-1.5 w-2 rounded-[2px]",
            n <= filled ? "bg-primary" : "bg-border",
          )}
        />
      ))}
    </span>
  );
}

/** The "Pick a size" table: one radio row per file or shard set. */
export function ModelDetailSizes() {
  const d = useModelDetail();
  const { pc } = d;
  const where = pc
    ? pc.gpuName && pc.gpuTotal !== null
      ? `Estimates for your ${pc.gpuName} ${formatBytes(pc.gpuTotal)} and ${formatBytes(pc.hardware.ramFree)} free RAM`
      : `Unknown GPU. Judged by ${formatBytes(pc.hardware.ramFree)} free RAM only`
    : null;

  return (
    <section className="flex flex-col gap-2" aria-label="Pick a size">
      <div className="flex flex-wrap items-baseline gap-x-2.5">
        <h3 className="font-bold text-sm">Pick a size</h3>
        {where ? (
          <span className="text-muted-foreground text-xs">{where}</span>
        ) : null}
      </div>
      {d.loading && !d.error ? (
        <div aria-busy="true" className="flex flex-col gap-2">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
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
        <div className="overflow-hidden rounded-[10px] border">
          <div
            aria-hidden="true"
            className={cn(
              COLUMNS,
              "border-b bg-pane py-1.5 font-semibold text-[11px] text-muted-foreground",
            )}
          >
            <span />
            <span>File</span>
            <span>Size</span>
            <span>Quality</span>
            <span className="text-right">Fit</span>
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
                  "cursor-pointer border-b py-2.5 last:border-b-0 has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-inset has-data-checked:bg-accent-soft",
                  !c.option.complete && "cursor-not-allowed opacity-60",
                )}
              >
                <RadioGroupItem
                  value={c.option.key}
                  disabled={!c.option.complete}
                />
                <span className="flex min-w-0 flex-col">
                  <span
                    className="truncate font-medium font-mono text-[12.5px]"
                    title={c.option.label}
                  >
                    {c.option.label}
                  </span>
                  {c.option.key === d.best?.option.key ? (
                    <span className="font-semibold text-[10.5px] text-accent-text">
                      Best for your PC
                    </span>
                  ) : null}
                  {d.isInstalled(c) ? (
                    <span className="text-[10.5px] text-success">
                      In your library
                    </span>
                  ) : null}
                  {!c.option.complete ? (
                    <span className="text-[10.5px] text-muted-foreground">
                      Parts missing on Hugging Face
                    </span>
                  ) : c.option.files.length > 1 ? (
                    <span className="text-[10.5px] text-muted-foreground">
                      {c.option.files.length} parts
                    </span>
                  ) : null}
                </span>
                <span className="tabular-nums">
                  {formatBytes(c.option.size)}
                </span>
                <Pips label={c.option.label} />
                <span
                  className={cn(
                    "text-right font-semibold text-xs",
                    FIT_TONE[c.fit],
                  )}
                >
                  {FIT_LABELS[c.fit]}
                </span>
              </label>
            ))}
          </RadioGroup>
        </div>
      )}
    </section>
  );
}

/** The files the picked size downloads, plus the projector if the repo has one. */
export function ModelDetailFiles() {
  const d = useModelDetail();
  if (!d.choice) return null;
  return (
    <section className="flex flex-col gap-2" aria-label="Files">
      <h3 className="font-bold text-sm">Files</h3>
      <ul className="flex flex-col gap-1.5">
        {d.choice.option.files.map((file) => (
          <li
            key={file.path}
            className="flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs"
          >
            <span
              className="min-w-0 flex-1 truncate font-mono"
              title={file.path}
            >
              {file.path}
            </span>
            <span className="w-16 text-right tabular-nums">
              {formatBytes(file.size)}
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
