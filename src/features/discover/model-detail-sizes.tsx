import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/domain/bytes";
import { type Fit, qualityLabel } from "@/domain/discover";
import { cn } from "@/lib/utils";
import { useModelDetail } from "./model-detail";

const RUNS_ON: Record<Fit, string> = {
  gpu: "GPU",
  split: "GPU + RAM",
  ram: "RAM",
  none: "Too large",
};

const COLUMNS =
  "grid grid-cols-[16px_minmax(0,1fr)_72px_104px_88px] narrow:grid-cols-[16px_minmax(0,1fr)_64px_72px_80px] items-center gap-2 px-4";

/** The "Pick a size" table: one radio row per file or shard set. */
export function ModelDetailSizes() {
  const d = useModelDetail();

  return (
    <section className="flex flex-col gap-2" aria-label="Pick a size">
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
        <div className="overflow-hidden rounded-xl border bg-card">
          <div
            aria-hidden="true"
            className={cn(
              COLUMNS,
              "h-9 border-b text-muted-foreground text-xs",
            )}
          >
            <span className="col-span-2">Pick a size</span>
            <span className="text-right">File</span>
            <span className="pl-2">Quality</span>
            <span>Runs on</span>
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
                  "min-h-9 cursor-pointer border-b py-1 text-[13px] transition-colors last:border-b-0 hover:bg-accent/60 has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-inset has-data-checked:bg-accent",
                  !c.option.complete && "cursor-not-allowed opacity-60",
                )}
              >
                <RadioGroupItem
                  value={c.option.key}
                  disabled={!c.option.complete}
                />
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                  <span
                    className="truncate font-mono text-xs"
                    title={c.option.label}
                  >
                    {c.option.label}
                  </span>
                  {c.option.key === d.best?.option.key ? (
                    <span className="text-muted-foreground text-xs">
                      Best for this PC
                    </span>
                  ) : null}
                  {d.isInstalled(c) ? (
                    <span className="text-muted-foreground text-xs">
                      In your library
                    </span>
                  ) : null}
                  {!c.option.complete ? (
                    <span className="text-xs text-muted-foreground">
                      Parts missing on Hugging Face
                    </span>
                  ) : c.option.files.length > 1 ? (
                    <span className="text-xs text-muted-foreground">
                      {c.option.files.length} parts
                    </span>
                  ) : null}
                </span>
                <span className="text-right tabular-nums">
                  {formatBytes(c.option.size)}
                </span>
                <span className="pl-2">{qualityLabel(c.option.label)}</span>
                <span
                  className={c.fit === "none" ? "text-destructive" : undefined}
                >
                  {RUNS_ON[c.fit]}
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
    <section
      className="flex flex-col gap-3 rounded-xl border bg-card p-4"
      aria-label="Files"
    >
      <h3 className="font-semibold text-sm">Files</h3>
      <ul className="flex flex-col gap-2">
        {d.choice.option.files.map((file) => (
          <li key={file.path} className="flex items-center gap-2 text-xs">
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
          <li className="flex items-center gap-2 text-muted-foreground text-xs">
            <span className="min-w-0 flex-1 truncate font-mono">
              Vision projector (mmproj)
            </span>
            <span>Not downloaded, so images will not work</span>
          </li>
        ) : null}
      </ul>
    </section>
  );
}
