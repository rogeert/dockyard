const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/**
 * Formats a byte count in decimal units (1 GB = 10^9 bytes), the convention
 * Hugging Face and macOS use, so sizes match what people see on model pages.
 * Three significant digits keep columns readable at a glance.
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1000) return `${Math.round(bytes)} B`;

  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  // 999.95 rounds to "1000" at three digits; move it to the next unit.
  if (Number(value.toPrecision(3)) >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${UNITS[unit]}`;
}
