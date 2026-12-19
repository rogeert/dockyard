export type MemorySegment = { id: string; percent: number };

/**
 * Widths for the loaded-models bar, as percentages of `capacity` bytes. A
 * model without a reading yet takes no room; the total never passes 100.
 */
export function memorySegments(
  models: readonly { id: string; bytes: number | null }[],
  capacity: number,
): MemorySegment[] {
  if (capacity <= 0) return [];
  let left = 100;
  return models.flatMap(({ id, bytes }) => {
    if (bytes === null || bytes <= 0 || left <= 0) return [];
    const percent = Math.min(left, (bytes / capacity) * 100);
    left -= percent;
    return [{ id, percent }];
  });
}

/** The most GPU memory models may use: the cap when set, else the card. */
export function memoryCapacity(
  capMib: number,
  gpuTotalBytes: number | null,
): number {
  if (capMib > 0) return capMib * 1024 * 1024;
  return gpuTotalBytes ?? 0;
}
