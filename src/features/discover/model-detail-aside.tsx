import { DownloadRow } from "@/components/download-row";
import { FitYard } from "@/components/hold";
import { formatBytes } from "@/domain/bytes";
import { hullFor } from "@/domain/hold";
import { useHullColours } from "@/queries/hold";
import { useSettings } from "@/queries/settings";
import { useServer } from "@/state/server";
import { useModelDetail } from "./model-detail";

const GPU_HEADROOM = 0.5e9;

/** The picked size laid over this PC's memory, and what else it affects. */
export function ModelDetailOnPc() {
  const d = useModelDetail();
  const settings = useSettings();
  const colours = useHullColours();
  const loaded = useServer((s) => s.models).filter((m) => m.state === "loaded");
  const status = useServer((s) => s.status);
  const { choice, pc } = d;
  if (!choice || !pc) return null;

  const { need, option } = choice;
  const router = status.state === "running" && status.model.mode === "router";
  const loadedBytes = loaded.reduce((sum, m) => sum + (m.gpuMemory ?? 0), 0);
  const crowded =
    pc.gpuTotal !== null &&
    loadedBytes + need.total > pc.gpuTotal - GPU_HEADROOM;
  const maxLoaded = settings.data?.server.router.maxLoaded;
  const diskAfter =
    pc.diskFree !== null && !d.installed ? pc.diskFree - option.size : null;
  const installedId = d.installed?.modelId;

  return (
    <section
      aria-label="How it fits this PC"
      className="flex flex-col gap-3 rounded-xl border bg-card p-4"
    >
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="font-semibold text-sm">How it fits this PC</h3>
        <span className="text-[13px] text-muted-foreground">
          {option.label}, with about {formatBytes(need.cache)} for the context
        </span>
      </div>
      <FitYard
        name={`${d.title} ${option.label}`}
        need={need.total}
        hardware={pc.hardware}
        colour={
          (installedId ? colours.get(installedId) : undefined) ??
          hullFor(d.repo)
        }
      />
      {router && loaded.length > 0 && pc.gpuTotal !== null ? (
        <p
          className={`text-[13px] ${crowded ? "text-warning" : "text-muted-foreground"}`}
        >
          {crowded ? "It may not fit next to" : "Fits next to"}{" "}
          {loaded.map((m) => m.alias).join(" and ")}
          {maxLoaded ? `, with up to ${maxLoaded} loaded at once` : ""}
        </p>
      ) : null}
      {diskAfter !== null ? (
        <p
          className={`text-[13px] ${diskAfter < 0 ? "text-destructive" : "text-muted-foreground"}`}
        >
          {diskAfter < 0
            ? "Not enough space on the models drive"
            : `Leaves ${formatBytes(diskAfter)} free on the models drive`}
        </p>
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
      className="rounded-xl border bg-card px-4 py-3"
    >
      <DownloadRow download={download} />
    </section>
  );
}
