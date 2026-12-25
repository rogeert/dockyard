import type { SystemSample } from "./system";

const GB = 1_000_000_000;
const GIB = 1024 * 1024 * 1024;

/** "AMD Ryzen 7, NVIDIA RTX 4070 12 GB, 32 GB RAM", without what is unknown. */
export function hardwareLine(sample: SystemSample | null): string {
  if (!sample) return "Reading this computer's hardware";
  const parts: string[] = [];
  if (sample.cpuName) parts.push(sample.cpuName);
  if (sample.gpu) {
    // Cards are sold in binary GB, so 12.9 decimal GB is a 12 GB card.
    parts.push(
      `${sample.gpu.name} ${Math.round(sample.gpu.memoryTotal / GIB)} GB`,
    );
  }
  if (sample.memoryTotal > 0) {
    parts.push(`${Math.round(sample.memoryTotal / GB)} GB RAM`);
  }
  return parts.join(", ");
}
