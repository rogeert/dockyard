import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { type Reading, readings, readingTop, series } from "@/domain/system";
import { useSystem } from "@/state/system";
import { Card, CardHead } from "./card";

/** Samples across the chart; Rust sends one a second. */
const SLOTS = 60;
const WIDTH = 600;
const HEIGHT = 200;

const valueText = (reading: Reading) => {
  if (reading.value === null) return "—";
  if (reading.unit === "%") return `${reading.display}%`;
  if (reading.unit.startsWith("of ")) return `${reading.display} GB`;
  return `${reading.display} ${reading.unit}`.trim();
};

const noteText = (reading: Reading) =>
  reading.unit.startsWith("of ")
    ? `${reading.unit}, ${reading.note}`
    : reading.note;

/** Six live readings; the chosen one is drawn large beside them. */
export function UsageCard() {
  const history = useSystem((s) => s.history);
  const error = useSystem((s) => s.error);
  const [picked, setPicked] = useState<Reading["key"] | null>(null);
  const latest = history.at(-1) ?? null;

  if (!latest && error) {
    return (
      <p
        role="alert"
        className="rounded-xl border bg-destructive-soft px-4 py-3 text-destructive"
      >
        Dockyard cannot read this computer's usage. {error}
      </p>
    );
  }

  const all = readings(latest);
  const wanted = picked ?? (latest && !latest.gpu ? "cpu" : "gpuMemory");
  const shown = all.find((r) => r.key === wanted) ?? all[0];
  return (
    <Card label="Usage" className="@container p-4">
      <div className="flex flex-col gap-4 @xl:flex-row @xl:gap-6">
        <div className="-mx-2 grid shrink-0 grid-cols-2 gap-0.5 @xl:-my-2 @xl:mr-0 @xl:w-64 @xl:grid-cols-1">
          {all.map((reading) => (
            <button
              key={reading.key}
              type="button"
              aria-pressed={reading.key === shown?.key}
              onClick={() => setPicked(reading.key)}
              className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 rounded-lg px-2 py-1 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted"
            >
              <span className="truncate">{reading.label}</span>
              <span className="font-medium tabular-nums">
                {latest ? (
                  valueText(reading)
                ) : (
                  <Skeleton className="mt-1 h-3 w-12" />
                )}
              </span>
              <span
                className="col-span-2 truncate text-muted-foreground text-xs"
                title={noteText(reading)}
              >
                {noteText(reading)}
              </span>
            </button>
          ))}
        </div>
        {shown ? (
          <UsageChart reading={shown} values={series(history, shown.key)} />
        ) : null}
      </div>
    </Card>
  );
}

function UsageChart({
  reading,
  values,
}: {
  reading: Reading;
  values: readonly number[];
}) {
  const known = reading.value !== null;
  const step = WIDTH / (SLOTS - 1);
  const offset = Math.max(0, SLOTS - values.length);
  const y = (value: number) => HEIGHT - 1 - value * (HEIGHT - 2);
  const points = values.map(
    (value, i) => `${((offset + i) * step).toFixed(1)} ${y(value).toFixed(1)}`,
  );
  const line = points.length > 1 ? `M${points.join("L")}` : "";
  const start = (offset * step).toFixed(1);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      <CardHead
        title={reading.key === "disk" ? "Models drive, used" : reading.label}
        note="last minute"
      />
      {known ? (
        <svg
          role="img"
          aria-label={`${reading.label} over the last minute, now ${valueText(reading)}`}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          className="min-h-44 w-full flex-1 overflow-visible"
        >
          <path
            d={[0, 0.25, 0.5, 0.75, 1]
              .map((at) => `M0 ${y(at)}H${WIDTH}`)
              .join("")}
            fill="none"
            vectorEffect="non-scaling-stroke"
            className="stroke-border"
          />
          {line ? (
            <>
              <path
                d={`${line}L${WIDTH} ${HEIGHT}L${start} ${HEIGHT}Z`}
                className="fill-foreground/6"
              />
              <path
                d={line}
                fill="none"
                strokeWidth={1.5}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                className="stroke-foreground"
              />
            </>
          ) : null}
        </svg>
      ) : (
        <p className="flex min-h-44 flex-1 items-center justify-center text-center text-[13px] text-muted-foreground">
          {reading.note}
        </p>
      )}
      <div
        aria-hidden="true"
        className="flex justify-between text-muted-foreground text-xs"
      >
        <span>1 min ago</span>
        {known ? <span>top of the chart is {readingTop(reading)}</span> : null}
        <span>now</span>
      </div>
    </div>
  );
}
