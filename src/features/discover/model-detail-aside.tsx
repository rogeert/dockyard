import { DownloadRow } from "@/components/download-row";
import { formatBytes } from "@/domain/bytes";
import { type Fit, formatUpdated, repoAuthor } from "@/domain/discover";
import { cn } from "@/lib/utils";
import { useSettings } from "@/queries/settings";
import { useServer } from "@/state/server";
import { useModelDetail } from "./model-detail";

const GB = 1e9;
const GPU_HEADROOM = 0.5 * GB;

const BAR_TONE: Record<Fit, string> = {
  gpu: "bg-success",
  split: "bg-warning",
  ram: "bg-warning",
  none: "bg-destructive",
};

const TEXT_TONE: Record<Fit, string> = {
  gpu: "text-success",
  split: "text-warning",
  ram: "text-warning",
  none: "text-destructive",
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
    <div className="flex justify-between gap-2.5 border-t pt-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("text-right font-semibold", tone)}>{children}</span>
    </div>
  );
}

/** What the picked size needs next to what this PC has. */
export function ModelDetailOnPc() {
  const d = useModelDetail();
  const settings = useSettings();
  const loaded = useServer((s) => s.models).filter((m) => m.state === "loaded");
  const status = useServer((s) => s.status);
  const { choice, pc } = d;
  if (!choice || !pc) return null;

  const need = choice.need;
  const capacity = pc.gpuTotal ?? pc.hardware.ramFree;
  const fill = capacity > 0 ? Math.min(1, need.total / capacity) : 1;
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

  return (
    <section
      aria-label="On your PC"
      className="flex flex-col gap-2.5 rounded-[10px] border bg-pane p-3.5"
    >
      <h3 className="font-bold text-sm">On your PC</h3>
      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between text-xs">
          <span className="text-muted-foreground">
            {pc.gpuTotal !== null ? "GPU memory needed" : "Memory needed"}
          </span>
          <span className="font-semibold tabular-nums">
            about {formatBytes(need.total)}
          </span>
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: a native meter cannot carry the marker and tone. */}
        <div
          role="meter"
          aria-label={
            pc.gpuTotal !== null ? "GPU memory needed" : "Memory needed"
          }
          aria-valuemin={0}
          aria-valuemax={capacity}
          aria-valuenow={Math.min(need.total, capacity)}
          aria-valuetext={`${formatBytes(need.total)} of ${formatBytes(capacity)}`}
          className="relative h-2 overflow-hidden rounded-full bg-border"
        >
          <div
            className={cn("h-full rounded-full", BAR_TONE[choice.fit])}
            style={{ width: `${fill * 100}%` }}
          />
          {marker !== null ? (
            <div
              aria-hidden="true"
              className="absolute inset-y-0 w-0.5 bg-foreground/60"
              style={{ left: `${marker * 100}%` }}
            />
          ) : null}
        </div>
        <span className="text-[11px] text-muted-foreground">
          File {formatBytes(need.file)}
          {need.projector > 0
            ? ` + projector ${formatBytes(need.projector)}`
            : ""}{" "}
          + context cache about {formatBytes(need.cache)}.{" "}
          {pc.gpuTotal !== null
            ? `Your GPU has ${formatBytes(pc.gpuTotal)}; the line marks what stays usable.`
            : "No GPU reading, so this is judged by free RAM."}
        </span>
      </div>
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
    </section>
  );
}

/** The live download for the picked size, with its pause and cancel actions. */
export function ModelDetailProgress() {
  const { download } = useModelDetail();
  if (!download || download.state.state === "done") return null;
  return (
    <section
      aria-label="Download"
      className="rounded-[10px] border px-3.5 py-3"
    >
      <DownloadRow download={download} />
    </section>
  );
}

export function ModelDetailInfo() {
  const d = useModelDetail();
  const about = d.info?.about;
  const rows: [string, string][] = [
    ["Author", repoAuthor(d.repo)],
    ["Architecture", about?.architecture ?? "—"],
    ["Updated", about ? formatUpdated(about.lastModified, Date.now()) : "—"],
    ["Format", "GGUF"],
  ];
  return (
    <section
      aria-label="Details"
      className="rounded-[10px] border px-3.5 py-3 text-xs"
    >
      <dl className="flex flex-col gap-1.5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-2.5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="truncate text-right font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
