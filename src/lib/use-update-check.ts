import { useEffect } from "react";
import { useUpdates } from "@/state/updates";

/** One quiet check when Dockyard starts, if the person allows it. */
export function useUpdateCheck() {
  useEffect(() => {
    const { checkOnStart, check } = useUpdates.getState();
    if (checkOnStart) void check({ quiet: true });
  }, []);
}
