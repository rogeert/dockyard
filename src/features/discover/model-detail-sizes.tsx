import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/domain/bytes";
import { qualityPips } from "@/domain/discover";
import { qualityWord } from "@/domain/discover-pick";
import { cn } from "@/lib/utils";
import { FitIcon } from "./fit-pill";
import { useModelDetail } from "./model-detail";

const COLUMNS =
  "grid grid-cols-[18px_76px_62px_minmax(0,1fr)] items-center gap-x-1.5 px-2";

/** The size table: one radio row per file or shard set. */
export function ModelDetailSizes() {
  const d = useModelDetail();
  const { pc } = d;
  const where = pc
    ? pc.gpuName && pc.gpuTotal !== null
      ? `${pc.gpuName}, ${formatBytes(pc.gpuTotal)}`
      : `no GPU found, ${formatBytes(pc.hardware.ramFree)} free RAM`
    : null;

  return (
    <section className="flex flex-col gap-1.5" aria-label="Size">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold text-[11.5px] text-muted-foreground">
          Choose size
        </h3>
        {where ? (
          <span
            className="truncate text-[11.5px] text-muted-foreground"
            title={`Estimates for ${where}`}
          >
            fit for {where}
          </span>
        ) : null}
      </div>
      {d.loading && !d.error ? (
        <div aria-busy="true" className="flex flex-col gap-1.5">
          <span className="sr-only">Loading sizes</span>
          <Skeleton className="h-[30px] w-full" />
          <Skeleton className="h-[30px] w-full" />
          <Skeleton className="h-[30px] w-full" />
        </div>
      ) : d.error ? (
        <div role="alert" className="flex flex-col gap-2 text-sm">
          <span className="text-destructive">{d.error}</span>
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            onClick={d.retry}
          >
            <RefreshCwIcon />
            Try again
          </Button>
        </div>
      ) : d.choices.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          This repository has no GGUF files Dockyard can verify.
        </p>
      ) : (
        <RadioGroup
          aria-label="Size"
          value={d.choice?.option.key ?? ""}
          onValueChange={(value) => {
            if (typeof value === "string") d.pick(value);
          }}
          className="gap-0.5"
        >
          {d.choices.map((c) => {
            const best = c.option.key === d.best?.option.key;
            const word = qualityWord(qualityPips(c.option.label));
            return (
              // biome-ignore lint/a11y/noLabelWithoutControl: the radio inside is the control.
              <label
                key={c.option.key}
                title={`Quality: ${word}${
                  c.option.files.length > 1
                    ? `, ${c.option.files.length} parts`
                    : ""
                }`}
                className={cn(
                  COLUMNS,
                  "h-[30px] cursor-pointer rounded-[7px] border border-transparent text-xs has-focus-visible:ring-2 has-focus-visible:ring-ring has-data-checked:border-primary has-data-checked:bg-accent-soft",
                  !c.option.complete && "cursor-not-allowed opacity-60",
                )}
              >
                <RadioGroupItem
                  value={c.option.key}
                  disabled={!c.option.complete}
                />
                <span className="truncate font-mono">{c.option.label}</span>
                <span className="font-mono text-foreground-2 tabular-nums">
                  {formatBytes(c.option.size)}
                </span>
                <span className="flex items-center justify-between gap-1.5">
                  {!c.option.complete ? (
                    <span className="truncate text-muted-foreground">
                      Parts missing
                    </span>
                  ) : d.isInstalled(c) ? (
                    <span className="truncate text-success">
                      In your library
                    </span>
                  ) : (
                    <span
                      className={cn(
                        "truncate",
                        best ? "text-accent-text" : "text-muted-foreground",
                      )}
                    >
                      {best ? "Recommended" : word}
                    </span>
                  )}
                  <FitIcon fit={c.fit} />
                </span>
              </label>
            );
          })}
        </RadioGroup>
      )}
    </section>
  );
}

/** The files the picked size downloads, with their checksums. */
export function ModelDetailFiles() {
  const d = useModelDetail();
  if (!d.choice) return null;
  return (
    <section className="flex flex-col gap-1.5" aria-label="Files">
      <h3 className="font-semibold text-[11.5px] text-muted-foreground">
        {d.choice.option.files.length > 1 ? "Files" : "File"}
      </h3>
      <ul className="flex flex-col gap-1.5">
        {d.choice.option.files.map((file) => (
          <li
            key={file.path}
            className="flex flex-col gap-0.5 rounded-lg border bg-background px-2.5 py-1.5"
          >
            <div className="flex items-baseline gap-2">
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
                ? `SHA-256 ${file.sha256.slice(0, 6)}…${file.sha256.slice(-6)}`
                : "No checksum from Hugging Face, unverified"}
            </span>
          </li>
        ))}
        {d.info?.about.hasProjector ? (
          <li className="rounded-lg border border-dashed px-2.5 py-1.5 text-muted-foreground text-xs">
            Vision projector (mmproj) is not downloaded, so images will not
            work.
          </li>
        ) : null}
      </ul>
    </section>
  );
}
