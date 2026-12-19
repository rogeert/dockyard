/**
 * A small line chart of values between 0 and 1, oldest on the left. It is
 * decoration beside a number that says the same, so screen readers skip it.
 */
export function Sparkline({
  values,
  slots = 60,
  className,
}: {
  values: readonly number[];
  slots?: number;
  className?: string;
}) {
  if (values.length < 2) {
    return (
      <svg aria-hidden="true" className={className} viewBox="0 0 120 32" />
    );
  }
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
        className="fill-primary/15"
      />
      <polyline
        points={points.join(" ")}
        fill="none"
        vectorEffect="non-scaling-stroke"
        strokeWidth={1.5}
        strokeLinejoin="round"
        className="stroke-primary"
      />
    </svg>
  );
}
