import { DownloadRow } from "@/components/download-row";
import { formatBytes } from "@/domain/bytes";
import { type Fit, GPU_HEADROOM } from "@/domain/discover";
import { cn } from "@/lib/utils";
import { useSettings } from "@/queries/settings";
import { useServer } from "@/state/server";
import { useModelDetail } from "./model-detail";

const TEXT_TONE: Record<Fit, string> = {
  gpu: "text-success",
  split: "text-warning",
  ram: "text-warning",
  none: "text-destructive",
};

const VERDICT: Record<Fit, string> = {
  gpu: "fits GPU",
  split: "spills into RAM",
  ram: "fits RAM",
  none: "too large for this PC",
};

const RUNS_ON: Record<Fit, string> = {
  gpu: "GPU",
  split: "GPU + RAM",
  ram: "CPU and RAM",
  none: "Too large for this PC",
};

function Row({
  label,
  children,
  tone,
}: {
  label: string;
  children: string;
  tone?: string;
}) {
  return (
    <div className="flex justify-between gap-2.5 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("text-right font-medium", tone)}>{children}</span>
    </div>
  );
}

/** Weights and context cache of the picked size, against the GPU. */
export function ModelDetailOnPc() {
  const d = useModelDetail();
  const settings = useSettings();
  const loaded = useServer((s) => s.models).filter((m) => m.state === "loaded");
  const status = useServer((s) => s.status);
  const { choice, pc } = d;
  if (!choice || !pc) return null;

  const need = choice.need;
  const capacity = pc.gpuTotal ?? pc.hardware.ramFree;
  const share = (bytes: number) =>
    capacity > 0 ? Math.min(100, (bytes / capacity) * 100) : 0;
  const weights = share(need.file + need.projector);
  const cache = Math.min(100 - weights, share(need.cache));
  const marker =
    pc.gpuTotal !== null && pc.gpuTotal > 0
      ? Math.max(0, (pc.gpuTotal - GPU_HEADROOM) / pc.gpuTotal)
      : null;

  const router = status.state === "running" && status.model.mode === "router";
  const loadedBytes = loaded.reduce((sum, m) => sum + (m.gpuMemory ?? 0), 0);
  const crowded =
    pc.gpuTotal !== null &&
    loadedBytes + need.total > pc.gpuTotal - GPU_HEADROOM;
  const maxLoaded = settings.data?.server.router.maxLoaded;
  const diskAfter =
    pc.diskFree !== null && !d.installed
      ? pc.diskFree - choice.option.size
      : null;
  const target = pc.gpuTotal !== null ? "GPU" : "free RAM";
  const showRows =
    (router && loaded.length > 0) || diskAfter !== null || choice.fit !== "gpu";

  return (
    <section aria-label="On your PC" className="border-b px-5 py-3.5">
      <div className="flex items-baseline">
        <h3 className="font-semibold text-[12.5px]">On your PC</h3>
        <span className="ml-auto text-muted-foreground text-xs">
          {choice.option.label} with a 4K context cache, estimated
        </span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a native meter cannot carry the marker and two segments. */}
      <div
        role="meter"
        aria-label={`Memory needed on your ${target}`}
        aria-valuemin={0}
        aria-valuemax={capacity}
        aria-valuenow={Math.min(need.total, capacity)}
        aria-valuetext={`${formatBytes(need.total)} of ${formatBytes(capacity)}`}
        className="relative my-2.5 flex h-2.5 gap-0.5 overflow-hidden rounded-[5px] bg-rail"
      >
        <span className="h-full bg-primary" style={{ width: `${weights}%` }} />
        <span
          className="h-full bg-primary opacity-50"
          style={{ width: `${cache}%` }}
        />
        {marker !== null ? (
          <span
            aria-hidden="true"
            className="absolute inset-y-0 w-0.5 bg-foreground/60"
            style={{ left: `${marker * 100}%` }}
          />
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-muted-foreground text-xs">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-[2px] bg-primary" />
          Weights {formatBytes(need.file + need.projector)}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-[2px] bg-primary opacity-50" />
          Context {formatBytes(need.cache)}
        </span>
        <span
          className={cn("ml-auto font-medium", TEXT_TONE[choice.fit])}
          title={
            pc.gpuTotal !== null
              ? "The line marks the GPU memory that stays usable."
              : "No GPU reading, so this is judged by free RAM."
          }
        >
          {formatBytes(need.total)} of {formatBytes(capacity)} ·{" "}
          {VERDICT[choice.fit]}
        </span>
      </div>
      {showRows ? (
        <div className="mt-2.5 flex flex-col gap-1.5 border-t pt-2.5">
          <Row label="Runs on" tone={TEXT_TONE[choice.fit]}>
            {RUNS_ON[choice.fit]}
          </Row>
          {router && loaded.length > 0 ? (
            <Row
              label="Stays loaded next to"
              tone={crowded ? "text-warning" : undefined}
            >
              {`${loaded.map((m) => m.alias).join(", ")}${
                crowded ? ". May not all fit" : ""
              }${maxLoaded ? ` (up to ${maxLoaded} at once)` : ""}`}
            </Row>
          ) : null}
          {diskAfter !== null ? (
            <Row
              label="Disk after download"
              tone={diskAfter < 0 ? "text-destructive" : undefined}
            >
              {diskAfter < 0
                ? "Not enough space"
                : `${formatBytes(diskAfter)} free`}
            </Row>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** The live download for the picked size, with its pause and cancel actions. */
export function ModelDetailProgress() {
  const { download } = useModelDetail();
  if (!download || download.state.state === "done") return null;
  return (
    <section aria-label="Download" className="border-b px-5 py-3">
      <DownloadRow download={download} />
    </section>
  );
}
