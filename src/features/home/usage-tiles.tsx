import type { ReactNode } from "react";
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

/** One hairline-divided block of six cells that wraps on narrow windows. */
function Strip({ busy, children }: { busy?: boolean; children: ReactNode }) {
  return (
    <section aria-label="Usage" aria-busy={busy} className="flex flex-col">
      <div className="mb-2 flex items-center">
        <h2 className="font-semibold text-[12.5px]">Live usage</h2>
        <span className="ml-auto text-muted-foreground text-xs">
          Last 60 seconds · every 1 s
        </span>
      </div>
      {children}
    </section>
  );
}

const GRID =
  "grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-3 xl:grid-cols-6";

/** The six live usage cells, or skeletons until the first sample arrives. */
export function UsageTiles() {
  const history = useSystem((s) => s.history);
  const error = useSystem((s) => s.error);
  const latest = history.at(-1) ?? null;

  if (!latest) {
    return (
      <Strip busy={!error}>
        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive bg-destructive-soft px-4 py-3"
          >
            Dockyard cannot read this computer's usage. {error}
          </p>
        ) : (
          <div className={GRID}>
            {["cpu", "ram", "gpu", "vram", "temp", "disk"].map((key) => (
              <div
                key={key}
                className="flex flex-col gap-2.5 bg-background px-3.5 py-3"
              >
                <Skeleton className="h-3 w-2/5" />
                <Skeleton className="h-5 w-3/5" />
                <Skeleton className="h-9 w-full" />
              </div>
            ))}
          </div>
        )}
      </Strip>
    );
  }
  return (
    <Strip>
      <div className={GRID}>
        {readings(latest).map((reading) => (
          <div
            key={reading.key}
            title={reading.note}
            className="flex min-w-0 flex-col bg-background px-3.5 pt-3 pb-2.5"
          >
            <span className="text-muted-foreground text-xs">
              {reading.label}
            </span>
            <span className="mt-0.5 mb-1.5 truncate font-semibold text-xl tabular-nums">
              {reading.display}
              {reading.unit ? (
                <span className="font-normal text-[13px] text-foreground-2">
                  {" "}
                  {reading.unit}
                </span>
              ) : null}
            </span>
            {reading.value == null ? (
              <span className="line-clamp-2 min-h-9 text-muted-foreground text-xs">
                {reading.note}
              </span>
            ) : reading.key === "disk" ? (
              <div className="flex min-h-9 flex-col justify-end gap-1.5">
                <div
                  role="img"
                  aria-label={`${Math.round((reading.value / reading.max) * 100)}% used`}
                  className="h-1.5 rounded-full bg-rail"
                >
                  <div
                    className="h-1.5 rounded-full bg-primary"
                    style={{
                      width: `${Math.min(100, (reading.value / reading.max) * 100)}%`,
                    }}
                  />
                </div>
                <span className="text-muted-foreground text-xs">
                  {reading.note} total
                </span>
              </div>
            ) : (
              <Sparkline
                values={series(history, reading.key)}
                tone={TONES[reading.key]}
                className="h-9 w-full"
              />
            )}
          </div>
        ))}
      </div>
    </Strip>
  );
}
