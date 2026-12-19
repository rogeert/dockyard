import type { Hardware } from "@/domain/discover";
import { useSystem } from "@/state/system";

export type PcSummary = {
  hardware: Hardware;
  gpuName: string | null;
  gpuTotal: number | null;
  ramTotal: number;
  diskFree: number | null;
};

/** What this PC can hold, from the latest usage sample; null before the first. */
export function usePc(): PcSummary | null {
  const sample = useSystem((s) => s.history.at(-1));
  if (!sample) return null;
  return {
    hardware: {
      gpu: sample.gpu?.memoryTotal ?? null,
      ramFree: Math.max(0, sample.memoryTotal - sample.memoryUsed),
    },
    gpuName: sample.gpu?.name ?? null,
    gpuTotal: sample.gpu?.memoryTotal ?? null,
    ramTotal: sample.memoryTotal,
    diskFree: sample.diskFree,
  };
}
