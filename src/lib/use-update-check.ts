import { useEffect } from "react";
import { CHECK_EVERY_MS, checkIsDue } from "@/domain/updates";
import { useUpdates } from "@/state/updates";

/**
 * Checks for an app update shortly after start and then daily, while the
 * person allows it. Development builds have no release to compare with.
 */
export function useUpdateCheck() {
  const autoCheck = useUpdates((s) => s.autoCheck);
  useEffect(() => {
    if (!autoCheck || import.meta.env.DEV) return;
    const run = () => {
      const { lastCheckedAt, check } = useUpdates.getState();
      if (checkIsDue(lastCheckedAt, Date.now())) void check();
    };
    // Give start-up its network and disk first.
    const first = setTimeout(run, 10_000);
    const daily = setInterval(run, CHECK_EVERY_MS / 24);
    return () => {
      clearTimeout(first);
      clearInterval(daily);
    };
  }, [autoCheck]);
}
