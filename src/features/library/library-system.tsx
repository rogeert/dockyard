import { Sparkline, type SparklineTone } from "@/components/sparkline";
import { Skeleton } from "@/components/ui/skeleton";
import { hardwareLine } from "@/domain/library";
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

// The artboard's order: processing first, then memory, then temperature, disk.
const ORDER: Reading["key"][] = [
  "cpu",
  "memory",
  "gpu",
  "gpuMemory",
  "temperature",
  "disk",
];

const CELL = "flex min-w-0 flex-col gap-0.5 border-r border-b px-3 py-2.5";

/** Live CPU, memory, GPU and drive readings with a short history each. */
export function LibrarySystem() {
  const history = useSystem((s) => s.history);
  const error = useSystem((s) => s.error);
  const latest = history.at(-1) ?? null;
  const all = readings(latest);
  const cells = ORDER.map((key) => all.find((r) => r.key === key)).filter(
    (r): r is Reading => r !== undefined,
  );

  return (
    <section
      aria-label="This PC"
      aria-busy={!latest && !error}
      className="min-w-0"
    >
      <div className="flex items-baseline justify-between">
        <h2 className="font-semibold text-[15px]">This PC</h2>
        <span className="text-muted-foreground text-xs">Last 60 seconds</span>
      </div>
      {error && !latest ? (
        <p
          role="alert"
          className="mt-2 rounded-lg border border-destructive bg-destructive-soft px-3 py-2"
        >
          Dockyard cannot read this computer's usage. {error}
        </p>
      ) : (
        <div className="mt-2 grid grid-cols-3 border-t border-l">
          {cells.map((reading) => (
            <div key={reading.key} className={CELL} title={reading.note}>
              <span className="font-semibold text-[11.5px] text-muted-foreground">
                {reading.label}
              </span>
              {latest ? (
                <span className="truncate font-semibold text-sm tabular-nums">
                  {reading.display}
                  {reading.unit ? (
                    <span className="font-normal text-foreground-2">
                      {" "}
                      {reading.unit}
                    </span>
                  ) : null}
                </span>
              ) : (
                <Skeleton className="my-0.5 h-4 w-3/5" />
              )}
              {!latest ? (
                <Skeleton className="mt-1 h-6 w-full" />
              ) : reading.value == null ? (
                <span className="line-clamp-2 min-h-6 text-muted-foreground text-xs">
                  {reading.note}
                </span>
              ) : reading.key === "disk" ? (
                <div
                  role="img"
                  aria-label={`${Math.round((reading.value / reading.max) * 100)}% used`}
                  className="my-2.5 h-1.5 rounded-full bg-border"
                >
                  <div
                    className="h-1.5 rounded-full bg-foreground-2"
                    style={{
                      width: `${Math.min(100, (reading.value / reading.max) * 100)}%`,
                    }}
                  />
                </div>
              ) : (
                <Sparkline
                  values={series(history, reading.key)}
                  tone={TONES[reading.key]}
                  className="h-6 w-full"
                />
              )}
            </div>
          ))}
        </div>
      )}
      <p className="mt-1.5 truncate text-muted-foreground text-xs">
        {hardwareLine(latest)}
      </p>
    </section>
  );
}
