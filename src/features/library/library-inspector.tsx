import {
  AlertTriangleIcon,
  CheckIcon,
  FolderOpenIcon,
  Loader2Icon,
  SquareIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { CopyButton } from "@/components/copy-button";
import { Shortcut } from "@/components/shortcut";
import { Button } from "@/components/ui/button";
import { UnavailableAction } from "@/components/unavailable-action";
import { formatBytes } from "@/domain/bytes";
import { baseName } from "@/domain/download-view";
import {
  FIT_TEXT,
  fitOnGpu,
  type PlayCommand,
  type PlayPlan,
  requestsFor,
} from "@/domain/library";
import type { ModelStatus } from "@/domain/model-status";
import {
  formatAge,
  type LocalModel,
  modelQuant,
  modelTitle,
} from "@/domain/models";
import { servedModelId } from "@/domain/server";
import { AppShellInspector } from "@/features/shell/app-shell";
import { isMac } from "@/lib/platform";
import { useRevealModel } from "@/queries/models";
import { useServer } from "@/state/server";
import { useSystem } from "@/state/system";
import { useLibrary } from "./library";
import { ModelCoverSmall } from "./library-tiles";
import { useRequests } from "./use-requests";

const LABEL = "font-semibold text-[11.5px] text-muted-foreground";

const PLAY_LABELS: Record<PlayCommand, string> = {
  load: "Load",
  unload: "Unload",
  "start-single": "Serve this model",
  "start-router": "Start for all models",
  "stop-server": "Stop serving",
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[25px] items-center justify-between gap-3 border-b text-[12.5px]">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right">{children}</dd>
    </div>
  );
}

/** The picked model: what it does now, how it fits, and what can be done. */
export function LibraryInspector() {
  const { selected } = useLibrary();
  if (!selected) {
    return (
      <AppShellInspector label="Selected model">
        <p className="text-muted-foreground">
          Pick a model to see its details and use it.
        </p>
      </AppShellInspector>
    );
  }
  // Keyed so one model's error or copy state never carries to the next.
  return <Selected key={selected.id} model={selected} />;
}

function PrimaryAction({ model, plan }: { model: LocalModel; plan: PlayPlan }) {
  const { run } = useLibrary();
  const className = "flex-1 justify-center";
  switch (plan.kind) {
    case "blocked":
      return (
        <UnavailableAction reason={plan.reason} className={className}>
          Play
        </UnavailableAction>
      );
    case "busy":
      return (
        <Button variant="outline" disabled className={className}>
          <Loader2Icon className="animate-spin motion-reduce:animate-none" />
          Working…
        </Button>
      );
    case "stop":
      return (
        <Button
          variant="outline"
          className={className}
          onClick={() => run(model, plan)}
        >
          <SquareIcon className="size-3 fill-current" />
          {PLAY_LABELS[plan.command]}
        </Button>
      );
    case "play":
      return (
        <Button className={className} onClick={() => run(model, plan)}>
          {PLAY_LABELS[plan.command]}
        </Button>
      );
  }
}

function Selected({ model }: { model: LocalModel }) {
  const { scan, statusOf, planFor, aliasOf, serveOnly, askDelete } =
    useLibrary();
  const reveal = useRevealModel();
  const requests = useRequests();
  const servedSingle = useServer((s) => servedModelId(s.status) === model.id);
  const gpuTotal = useSystem((s) => s.history.at(-1)?.gpu?.memoryTotal ?? null);
  const gpuUsed = useSystem((s) => s.history.at(-1)?.gpu?.memoryUsed ?? null);

  const state = statusOf(model);
  const plan = planFor(model);
  const alias = aliasOf(model);
  const quant = modelQuant(model);
  const held =
    state.kind === "loaded" ||
    state.kind === "loading" ||
    state.kind === "asleep";
  const loadedBytes = state.kind === "loaded" ? state.gpuMemory : null;
  const fit = fitOnGpu({
    modelBytes: loadedBytes ?? model.size,
    loaded: loadedBytes !== null,
    gpuTotal,
    gpuUsed,
  });
  const mine = requestsFor(requests, alias, servedSingle);
  const file = model.files[0];
  const showServeOnly =
    plan.kind !== "stop" &&
    !(plan.kind === "play" && plan.command === "start-single");

  return (
    <AppShellInspector label="Selected model">
      <span className={LABEL}>Selected model</span>
      <div className="flex items-center gap-3">
        <ModelCoverSmall model={model} held={held} />
        <div className="min-w-0">
          <h2 className="break-words font-bold text-[19px] leading-tight tracking-tight">
            {modelTitle(model)}
          </h2>
          <p className="truncate text-[12.5px] text-muted-foreground">
            {[
              model.gguf?.architecture,
              quant,
              `${formatBytes(model.size)} on disk`,
            ]
              .filter(Boolean)
              .join(", ")}
          </p>
        </div>
      </div>

      <div className="flex items-start gap-2">
        <PrimaryAction model={model} plan={plan} />
        {showServeOnly ? (
          plan.kind === "blocked" ? null : (
            <Button
              variant="outline"
              className="flex-1 justify-center"
              disabled={plan.kind === "busy"}
              onClick={() => serveOnly(model)}
            >
              Serve only this
            </Button>
          )
        ) : null}
      </div>

      <p
        className="flex items-center text-[12.5px] text-foreground-2"
        aria-live="polite"
      >
        <span
          aria-hidden="true"
          className={`mr-2 size-[7px] shrink-0 rounded-full ${held ? "bg-primary" : "bg-muted-foreground/40"}`}
        />
        {statusLine(state, mine.lastAtMs)}
      </p>
      {model.headerError ? (
        <p className="flex items-center gap-2 text-sm text-warning">
          <AlertTriangleIcon className="size-4 shrink-0" />
          {model.headerError}
        </p>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <span className={LABEL}>Name apps use</span>
        <div className="flex h-8 items-center justify-between gap-2 rounded-[7px] border border-line-strong bg-background pr-1 pl-2.5">
          <code
            className="min-w-0 truncate font-mono text-[12.5px]"
            title={alias}
          >
            {alias}
          </code>
          <CopyButton text={alias} label={`Copy the name ${alias}`} />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className={LABEL}>Fit on this PC</span>
        {fit.totalBytes === null ? (
          <p className="text-muted-foreground text-xs">{FIT_TEXT.unknown}</p>
        ) : (
          <>
            <div
              role="img"
              aria-label={`${formatBytes(fit.modelBytes)} of ${formatBytes(fit.totalBytes)} GPU memory`}
              className="flex h-2 overflow-hidden rounded-full bg-border"
            >
              <span
                className={
                  fit.verdict === "too-big" ? "bg-warning" : "bg-primary"
                }
                style={{ width: `${fit.modelPercent}%` }}
              />
              <span
                className="bg-line-strong"
                style={{ width: `${fit.otherPercent}%` }}
              />
            </div>
            <div className="flex justify-between gap-2 text-xs">
              <span className="flex items-center gap-1.5">
                {fit.verdict === "fits" ? (
                  <CheckIcon className="size-3.5 text-success" />
                ) : (
                  <AlertTriangleIcon className="size-3.5 text-warning" />
                )}
                {FIT_TEXT[fit.verdict]}
              </span>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {formatBytes(fit.modelBytes)} of {formatBytes(fit.totalBytes)}
              </span>
            </div>
          </>
        )}
      </div>

      <div>
        <span className={LABEL}>Details</span>
        <dl className="mt-0.5">
          <Row label={model.files.length === 1 ? "File" : "Files"}>
            <span
              className="block truncate font-mono text-[11.5px]"
              title={file?.path}
            >
              {file ? baseName(file.path) : "—"}
              {model.files.length > 1
                ? ` + ${model.files.length - 1} more`
                : ""}
            </span>
          </Row>
          <Row label="Parameters, context">
            {model.gguf?.sizeLabel ?? "Unknown"}
            {model.gguf?.contextLength
              ? `, up to ${model.gguf.contextLength.toLocaleString("en")}`
              : ""}
          </Row>
          <Row label="Changed">{formatAge(model.modified, Date.now())}</Row>
          <Row label="Integrity">
            <span title="Dockyard checks SHA-256 for the files it downloads. Files added by hand have nothing to check against.">
              Not checked
            </span>
          </Row>
        </dl>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border px-2.5 py-2">
          <div className={LABEL}>Requests this session</div>
          <div className="font-semibold text-[15px] tabular-nums">
            {mine.count.toLocaleString("en")}
          </div>
        </div>
        <div className="rounded-lg border px-2.5 py-2">
          <div className={LABEL}>Average speed</div>
          <div className="font-semibold text-[15px] tabular-nums">
            {mine.averageSpeed === null
              ? "—"
              : `${mine.averageSpeed.toFixed(1)} tok/s`}
          </div>
        </div>
      </div>

      {reveal.error ? (
        <p role="alert" className="text-destructive text-sm">
          {reveal.error.message}
        </p>
      ) : null}
      <div className="mt-auto flex items-center justify-between gap-2 pt-1">
        <Button
          variant="ghost"
          className="text-foreground-2"
          disabled={reveal.isPending}
          onClick={() => reveal.mutate(model.id)}
          title={scan.root}
        >
          <FolderOpenIcon />
          Show in folder
        </Button>
        <Button
          variant="outline"
          className="text-destructive"
          aria-keyshortcuts={isMac ? "Backspace" : "Delete"}
          onClick={() => askDelete({ kind: "model", model })}
        >
          Remove, frees {formatBytes(model.size)}
          <Shortcut keys={isMac ? ["⌫"] : ["Del"]} />
        </Button>
      </div>
    </AppShellInspector>
  );
}

function statusLine(state: ModelStatus, lastAtMs: number | null): string {
  const last =
    lastAtMs === null
      ? ""
      : `, last request ${new Date(lastAtMs).toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })}`;
  switch (state.kind) {
    case "loaded":
      return `Loaded${state.gpuMemory === null ? "" : `, ${formatBytes(state.gpuMemory)} of GPU memory`}${last}`;
    case "loading":
      return "Loading…";
    case "asleep":
      return `Asleep, still in memory${last}`;
    case "idle":
      return `Not loaded${last}`;
    case "incomplete":
      return "Missing parts, so it cannot be used";
    case "unreadable":
      return "The file's header cannot be read";
  }
}
