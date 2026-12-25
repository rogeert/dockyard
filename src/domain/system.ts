import { integer, ParseError, record, string } from "./parse";

/** Mirrors `SystemSample` in `src-tauri/src/system.rs`. */
export type GpuSample = {
  name: string;
  load: number;
  memoryUsed: number;
  memoryTotal: number;
  temperature: number | null;
};

export type SystemSample = {
  atMs: number;
  cpuName: string;
  cpu: number;
  memoryUsed: number;
  memoryTotal: number;
  diskFree: number | null;
  diskTotal: number | null;
  gpu: GpuSample | null;
  serverMemory: number | null;
};

function number(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ParseError(`${what} is not a number.`);
  }
  return value;
}

const optionalInteger = (value: unknown, what: string) =>
  value == null ? null : integer(value, what);

export function parseSample(value: unknown): SystemSample {
  const r = record(value, "A usage sample");
  let gpu: GpuSample | null = null;
  if (r.gpu != null) {
    const g = record(r.gpu, "The GPU sample");
    gpu = {
      name: string(g.name, "The GPU name"),
      load: integer(g.load, "The GPU load"),
      memoryUsed: integer(g.memoryUsed, "GPU memory used"),
      memoryTotal: integer(g.memoryTotal, "GPU memory"),
      temperature: optionalInteger(g.temperature, "The GPU temperature"),
    };
  }
  return {
    atMs: integer(r.atMs, "The sample time"),
    cpuName: string(r.cpuName, "The CPU name"),
    cpu: number(r.cpu, "The CPU load"),
    memoryUsed: integer(r.memoryUsed, "Memory used"),
    memoryTotal: integer(r.memoryTotal, "Memory"),
    diskFree: optionalInteger(r.diskFree, "Free disk space"),
    diskTotal: optionalInteger(r.diskTotal, "Disk size"),
    gpu,
    serverMemory: optionalInteger(r.serverMemory, "The server's memory"),
  };
}

/** Readings shown as tiles, each a value out of a known maximum. */
export type Reading = {
  key: "cpu" | "memory" | "gpu" | "gpuMemory" | "disk" | "temperature";
  label: string;
  /** Current value, or null when this computer cannot report it. */
  value: number | null;
  max: number;
  display: string;
  unit: string;
  note: string;
};

const GB = 1_000_000_000;
const gb = (bytes: number) => (bytes / GB).toFixed(bytes >= 100 * GB ? 0 : 1);

/** Turns a sample into the six Home tiles. */
export function readings(sample: SystemSample | null): Reading[] {
  const gpu = sample?.gpu ?? null;
  const none = (key: Reading["key"], label: string, note: string): Reading => ({
    key,
    label,
    value: null,
    max: 1,
    display: "—",
    unit: "",
    note,
  });

  if (!sample) {
    return [
      none("cpu", "CPU", "Measuring…"),
      none("memory", "Memory", "Measuring…"),
      none("gpu", "GPU", "Measuring…"),
      none("gpuMemory", "GPU memory", "Measuring…"),
      none("disk", "Models drive", "Measuring…"),
      none("temperature", "GPU temperature", "Measuring…"),
    ];
  }
  const noGpu = "Only NVIDIA GPUs report this for now";
  return [
    {
      key: "cpu",
      label: "CPU",
      value: sample.cpu,
      max: 100,
      display: sample.cpu.toFixed(0),
      unit: "%",
      note: sample.cpuName || "All cores",
    },
    {
      key: "memory",
      label: "Memory",
      value: sample.memoryUsed,
      max: sample.memoryTotal,
      display: gb(sample.memoryUsed),
      unit: `of ${gb(sample.memoryTotal)} GB`,
      note:
        sample.serverMemory != null
          ? `llama-server uses ${gb(sample.serverMemory)} GB`
          : "Server not running",
    },
    gpu
      ? {
          key: "gpu",
          label: "GPU",
          value: gpu.load,
          max: 100,
          display: String(gpu.load),
          unit: "%",
          note: gpu.name,
        }
      : none("gpu", "GPU", noGpu),
    gpu
      ? {
          key: "gpuMemory",
          label: "GPU memory",
          value: gpu.memoryUsed,
          max: gpu.memoryTotal,
          display: gb(gpu.memoryUsed),
          unit: `of ${gb(gpu.memoryTotal)} GB`,
          note: `${gb(gpu.memoryTotal - gpu.memoryUsed)} GB free`,
        }
      : none("gpuMemory", "GPU memory", noGpu),
    sample.diskFree != null && sample.diskTotal != null
      ? {
          key: "disk",
          label: "Models drive",
          value: sample.diskTotal - sample.diskFree,
          max: sample.diskTotal,
          display: gb(sample.diskFree),
          unit: "GB free",
          note: `of ${gb(sample.diskTotal)} GB`,
        }
      : none("disk", "Models drive", "Unknown drive"),
    gpu?.temperature != null
      ? {
          key: "temperature",
          label: "GPU temperature",
          value: gpu.temperature,
          max: 100,
          display: String(gpu.temperature),
          unit: "°C",
          note: gpu.temperature >= 83 ? "Running hot" : "Normal",
        }
      : none("temperature", "GPU temperature", noGpu),
  ];
}

/** What the top of a reading's chart stands for, such as "32.0 GB". */
export function readingTop(reading: Reading): string {
  switch (reading.key) {
    case "cpu":
    case "gpu":
      return "100%";
    case "temperature":
      return "100 °C";
    case "memory":
    case "gpuMemory":
    case "disk":
      return `${gb(reading.max)} GB`;
  }
}

/** Keeps the latest `capacity` samples. */
export function pushSample(
  history: readonly SystemSample[],
  sample: SystemSample,
  capacity: number,
): SystemSample[] {
  const next = [...history, sample];
  return next.length > capacity ? next.slice(next.length - capacity) : next;
}

/** One tile's history as fractions of its maximum, oldest first. */
export function series(
  history: readonly SystemSample[],
  key: Reading["key"],
): number[] {
  return history.map((sample) => {
    const reading = readings(sample).find((r) => r.key === key);
    if (!reading || reading.value == null || reading.max <= 0) return 0;
    return Math.max(0, Math.min(1, reading.value / reading.max));
  });
}
