/** Where an app update stands, from the check to the restart. */
export type UpdateState =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "current"; checkedAt: number }
  | { state: "available"; update: UpdateInfo }
  | {
      state: "downloading";
      update: UpdateInfo;
      received: number;
      total: number | null;
    }
  | { state: "installing"; update: UpdateInfo }
  | { state: "failed"; message: string; update: UpdateInfo | null };

export type UpdateInfo = {
  version: string;
  /** Release notes as written on the GitHub release; may be empty. */
  notes: string;
  date: string | null;
};

/** Automatic checks run at most this often. */
export const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

export function checkIsDue(lastCheckedAt: number | null, now: number): boolean {
  return lastCheckedAt === null || now - lastCheckedAt >= CHECK_EVERY_MS;
}

/** 0 to 1, or null while the size is unknown. */
export function downloadShare(state: UpdateState): number | null {
  if (state.state !== "downloading" || !state.total) return null;
  return Math.min(1, state.received / state.total);
}

/** The update that is on offer or under way, if any. */
export function pendingUpdate(state: UpdateState): UpdateInfo | null {
  switch (state.state) {
    case "available":
    case "downloading":
    case "installing":
      return state.update;
    case "failed":
      return state.update;
    case "idle":
    case "checking":
    case "current":
      return null;
  }
}

/** A plain sentence for an updater error, which arrives as anything. */
export function updateErrorMessage(error: unknown): string {
  const text =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  if (/signature/i.test(text)) {
    return "The update's signature did not match, so it was not installed.";
  }
  if (/network|connect|dns|timed? ?out|request/i.test(text)) {
    return "Could not reach GitHub to check for updates.";
  }
  return text ? `The update failed: ${text}` : "The update failed.";
}
