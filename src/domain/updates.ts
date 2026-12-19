export type UpdateStatus =
  | { kind: "unknown" }
  | { kind: "checking" }
  | { kind: "current" }
  | { kind: "available"; version: string; notes: string }
  /** Progress runs from 0 to 1, or is null when the size is not known. */
  | { kind: "installing"; version: string; progress: number | null }
  | { kind: "failed"; message: string };

/** 0 to 1 from the bytes so far, or null while the size is unknown. */
export function installProgress(
  received: number,
  total: number,
): number | null {
  return total > 0 ? Math.min(1, received / total) : null;
}
