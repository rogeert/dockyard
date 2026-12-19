import { Sparkline, type SparklineTone } from "@/components/sparkline";
import { Skeleton } from "@/components/ui/skeleton";
import { type Reading, readings, series } from "@/domain/system";
import { useSystem } from "@/state/system";

const TONES: Record<Reading["key"], SparklineTone> = {
  cpu: "cpu",
  memory: "ram",
  gpu: "gpu",
  gpuMemory: "vram",
  disk: "disk",
  temperature: "temp",
};

/** The six live usage tiles, or skeletons until the first sample arrives. */
export function UsageTiles() {
  const history = useSystem((s) => s.history);
  const error = useSystem((s) => s.error);
  const latest = history.at(-1) ?? null;

  if (!latest) {
    return (
      <section
        aria-label="Usage"
        aria-busy={!error}
        className="grid grid-cols-3 gap-3"
      >
        {error ? (
          <p
            role="alert"
            className="col-span-3 rounded-[10px] border border-destructive bg-destructive-soft px-4 py-3"
          >
            Dockyard cannot read this computer's usage. {error}
          </p>
        ) : (
          ["cpu", "ram", "gpu", "vram", "disk", "temp"].map((key) => (
            <div
              key={key}
              className="flex flex-col gap-2.5 rounded-[10px] border px-4 py-3"
            >
              <Skeleton className="h-3 w-2/5" />
              <Skeleton className="h-[22px] w-3/5" />
              <Skeleton className="h-8 w-full" />
            </div>
          ))
        )}
      </section>
    );
  }
  return (
    <section aria-label="Usage" className="grid grid-cols-3 gap-3">
      {readings(latest).map((reading) => (
        <div
          key={reading.key}
          className="flex min-w-0 flex-col gap-0.5 rounded-[10px] border bg-background px-4 py-3"
        >
          <span className="text-muted-foreground text-xs">{reading.label}</span>
          <span className="font-heading font-semibold text-[23px] tabular-nums tracking-tight">
            {reading.display}
            {reading.unit ? (
              <span className="font-normal font-sans text-muted-foreground text-[13px] tracking-normal">
                {" "}
                {reading.unit}
              </span>
            ) : null}
          </span>
          <span className="truncate text-muted-foreground text-xs">
            {reading.note}
          </span>
          {reading.value == null ? null : (
            <Sparkline
              values={series(history, reading.key)}
              tone={TONES[reading.key]}
              className="mt-1 h-8 w-full"
            />
          )}
        </div>
      ))}
    </section>
  );
}
