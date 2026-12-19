export type SparklineTone = "cpu" | "ram" | "gpu" | "vram" | "disk" | "temp";

// Full class names so Tailwind can see them.
const TONES: Record<SparklineTone, { stroke: string; fill: string }> = {
  cpu: { stroke: "stroke-series-cpu", fill: "fill-series-cpu/15" },
  ram: { stroke: "stroke-series-ram", fill: "fill-series-ram/15" },
  gpu: { stroke: "stroke-series-gpu", fill: "fill-series-gpu/15" },
  vram: { stroke: "stroke-series-vram", fill: "fill-series-vram/15" },
  disk: { stroke: "stroke-series-disk", fill: "fill-series-disk/15" },
  temp: { stroke: "stroke-series-temp", fill: "fill-series-temp/15" },
};

/**
 * A small filled line chart of values between 0 and 1, oldest on the left,
 * in one of the series colours. It is decoration beside a number that says
 * the same, so screen readers skip it.
 */
export function Sparkline({
  values,
  slots = 60,
  tone,
  className,
}: {
  values: readonly number[];
  slots?: number;
  tone?: SparklineTone;
  className?: string;
}) {
  if (values.length < 2) {
    return (
      <svg aria-hidden="true" className={className} viewBox="0 0 120 32" />
    );
  }
  const colours = tone ? TONES[tone] : null;
  const offset = Math.max(0, slots - values.length);
  const step = 120 / (slots - 1);
  const points = values.map(
    (v, i) => `${((offset + i) * step).toFixed(1)},${(31 - v * 29).toFixed(1)}`,
  );
  const first = points[0]?.split(",")[0] ?? "0";
  return (
    <svg
      aria-hidden="true"
      className={className}
      viewBox="0 0 120 32"
      preserveAspectRatio="none"
    >
      <polygon
        points={`${first},32 ${points.join(" ")} 120,32`}
        className={colours?.fill ?? "fill-primary/15"}
      />
      <polyline
        points={points.join(" ")}
        fill="none"
        vectorEffect="non-scaling-stroke"
        strokeWidth={1.6}
        strokeLinejoin="round"
        className={colours?.stroke ?? "stroke-primary"}
      />
    </svg>
  );
}
