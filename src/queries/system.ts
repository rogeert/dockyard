import { useEffect } from "react";
import { toAppError } from "@/domain/app-error";
import { connectSystem, disconnectSystem } from "@/lib/tauri/system";
import { hasNativeWindow } from "@/lib/tauri/window";
import { useSystem } from "@/state/system";

/**
 * Streams live usage while the calling screen is shown. Rust stops sampling
 * when no window listens, so leaving the screen costs nothing.
 */
export function useSystemSamples(active = true): void {
  useEffect(() => {
    if (!hasNativeWindow || !active) return;
    const { add, setError } = useSystem.getState();
    connectSystem(add, setError).catch((error: unknown) =>
      setError(toAppError(error).message),
    );
    return () => {
      disconnectSystem().catch(() => {});
    };
  }, [active]);
}
