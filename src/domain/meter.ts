import type { Reading } from "./system";

/** How full a reading is, 0 to 100, for a thin bar. Unknown counts as empty. */
export function meterPercent(reading: Pick<Reading, "value" | "max">): number {
  if (reading.value === null || !(reading.max > 0)) return 0;
  return Math.min(100, Math.max(0, (reading.value / reading.max) * 100));
}

/** The short value beside a meter: "42%", "12.4 GB", or a dash. */
export function meterText(
  reading: Pick<Reading, "value" | "display" | "unit">,
): string {
  if (reading.value === null) return "—";
  if (reading.unit === "%") return `${reading.display}%`;
  // "of 32 GB" is the total, which the bar already shows.
  if (reading.unit.startsWith("of ")) return `${reading.display} GB`;
  return `${reading.display} ${reading.unit}`.trim();
}
