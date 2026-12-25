import { CheckIcon, CopyIcon, PlayIcon, SquareIcon } from "lucide-react";
import { useState } from "react";
import { HoldBar, HullChip, holdSize } from "@/components/hold";
import {
  InstallServerButton,
  useServeMode,
  useServerControl,
} from "@/components/server-controls";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { UnavailableAction } from "@/components/unavailable-action";
import { formatBytes } from "@/domain/bytes";
import { isActive, receivedBytes } from "@/domain/downloads";
import { hullFor } from "@/domain/hold";
import {
  formatDuration,
  isBusy,
  type ServerStatus,
  STATUS_LABELS,
} from "@/domain/server";
import { endpointUrl } from "@/domain/settings";
import { formatShortcut, SHORTCUTS } from "@/domain/shortcuts";
import { isMac } from "@/lib/platform";
import { useNow } from "@/lib/use-now";
import { useHold, useHullColours } from "@/queries/hold";
import { useSettings } from "@/queries/settings";
import { useDownloads } from "@/state/downloads";
import { useLayout } from "@/state/layout";
import { AppShellSidebarHeading } from "./app-shell";

/** The colour of the status dot: green running, red crashed, amber busy. */
function statusDotClass(status: ServerStatus): string {
  if (status.state === "running") return "bg-success";
  if (status.state === "crashed") return "bg-destructive";
  if (isBusy(status)) return "bg-warning";
  return "bg-muted-foreground";
}

/** What is in GPU memory (or RAM) right now, in miniature. */
export function SidebarHold() {
  const hold = useHold();
  const colours = useHullColours();
  const showModel = useLayout((s) => s.showModel);
  return (
    <section aria-label="Memory" className="narrow:hidden">
      <AppShellSidebarHeading
        note={hold.free === null ? undefined : `${formatBytes(hold.free)} free`}
      >
        {hold.kind === "gpu" ? "GPU memory" : "Memory"}
      </AppShellSidebarHeading>
      <HoldBar hold={hold} colours={colours} className="mx-2 mb-1 h-6" />
      {hold.items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => showModel(item.id)}
          className="flex h-6 w-full items-center gap-2 rounded-sm px-2 text-left text-[13px] outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          <HullChip
            colour={colours.get(item.id) ?? hullFor(item.id)}
            filled={!item.loading && !item.asleep}
          />
          <span className="min-w-0 flex-1 truncate text-foreground">
            {item.name}
          </span>
          <span className="text-muted-foreground tabular-nums">
            {item.loading || item.bytes === null
              ? holdSize(item)
              : formatBytes(item.bytes)}
          </span>
        </button>
      ))}
      {hold.items.length === 0 ? (
        <p className="px-2 text-[13px] text-muted-foreground">
          No model loaded
        </p>
      ) : null}
    </section>
  );
}

/** Downloads in progress, so they stay in view from any page. */
export function SidebarDownloads() {
  const downloads = useDownloads((s) => s.downloads);
  const showSection = useLayout((s) => s.showSection);
  const going = downloads.filter((d) => isActive(d.state));
  const paused = downloads.filter((d) => d.state.state === "paused").length;
  const first = going.find((d) => d.state.state !== "queued") ?? going[0];
  if (!first && paused === 0) return null;

  const share =
    first && first.total > 0
      ? Math.min(1, receivedBytes(first.state, first.total) / first.total)
      : 0;
  const rest = [
    going.length > 1 ? `${going.length - 1} more` : null,
    paused > 0 ? `${paused} paused` : null,
  ].filter(Boolean);
  return (
    <section aria-label="Downloads" className="narrow:hidden">
      <AppShellSidebarHeading>Downloading</AppShellSidebarHeading>
      <button
        type="button"
        onClick={() => showSection("downloads")}
        className="flex w-full flex-col rounded-sm px-2 text-left text-[13px] leading-6 outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
      >
        {first ? (
          <span className="flex w-full gap-2">
            <span className="min-w-0 flex-1 truncate text-foreground">
              {(first.file.split("/").at(-1) ?? first.file).replace(
                /\.gguf$/i,
                "",
              )}
            </span>
            <span className="text-muted-foreground tabular-nums">
              {Math.round(share * 100)}%
            </span>
          </span>
        ) : null}
        {rest.length > 0 ? (
          <span className="text-muted-foreground">{rest.join(", ")}</span>
        ) : null}
      </button>
    </section>
  );
}

/** The server at the sidebar's foot: state, address, Start or Stop. */
export function SidebarServer() {
  const control = useServerControl();
  const settings = useSettings();
  const { status } = control;
  const running = status.state === "running";
  const now = useNow(1000, running);
  const endpoint =
    status.state === "stopped"
      ? settings.data
        ? endpointUrl(settings.data.server)
        : null
      : endpointUrl(status.model);
  return (
    <section
      aria-label="Server"
      className="mb-2 flex flex-col gap-2 border-y px-2 py-3 narrow:items-center narrow:px-0"
    >
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className={`size-2 shrink-0 rounded-full ${statusDotClass(status)}`}
        />
        <span className="min-w-0 truncate font-medium text-foreground tabular-nums narrow:sr-only">
          {STATUS_LABELS[status.state]}
          {running ? `, ${formatDuration(now - status.readyMs)}` : ""}
        </span>
      </div>
      {endpoint ? <SidebarEndpoint endpoint={endpoint} /> : null}
      <SidebarServerAction control={control} />
    </section>
  );
}

function SidebarEndpoint({ endpoint }: { endpoint: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex h-6 items-center gap-1 narrow:hidden">
      <code className="min-w-0 flex-1 truncate font-mono text-xs">
        {endpoint.replace(/^https?:\/\//, "")}
      </code>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Copy the address"
              onClick={() => {
                navigator.clipboard
                  .writeText(endpoint)
                  .then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  })
                  .catch(() => {});
              }}
            />
          }
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </TooltipTrigger>
        <TooltipContent side="right">
          {copied ? "Copied" : "Copy the address"}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

function SidebarServerAction({
  control,
}: {
  control: ReturnType<typeof useServerControl>;
}) {
  const mode = useServeMode();
  const { status } = control;
  if (status.state === "running" || status.state === "starting") {
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="outline"
              className="w-full narrow:w-8 narrow:px-0"
              onClick={control.stop}
            />
          }
        >
          <SquareIcon />
          <span className="narrow:sr-only">Stop server</span>
        </TooltipTrigger>
        <TooltipContent side="right">
          Stop the server
          <Kbd>{formatShortcut(SHORTCUTS.stopServer, isMac)}</Kbd>
        </TooltipContent>
      </Tooltip>
    );
  }
  if (isBusy(status)) {
    return (
      <Button
        variant="outline"
        className="w-full narrow:w-8 narrow:px-0"
        disabled
      >
        <SquareIcon />
        <span className="narrow:sr-only">{STATUS_LABELS[status.state]}…</span>
      </Button>
    );
  }
  if (!control.binaryAvailable) {
    return (
      <InstallServerButton size="default" className="w-full narrow:hidden" />
    );
  }
  if (control.blocker) {
    return (
      <UnavailableAction
        reason={control.blocker}
        className="w-full narrow:w-8 narrow:px-0"
      >
        <PlayIcon />
        <span className="narrow:sr-only">Start server</span>
      </UnavailableAction>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            className="w-full narrow:w-8 narrow:px-0"
            onClick={control.start}
            disabled={control.pending}
          />
        }
      >
        <PlayIcon />
        <span className="narrow:sr-only">
          {status.state === "crashed" ? "Start again" : "Start server"}
        </span>
      </TooltipTrigger>
      <TooltipContent side="right">
        {mode === "router"
          ? "Serve every installed model"
          : "Serve the chosen model"}
        <Kbd>{formatShortcut(SHORTCUTS.startServer, isMac)}</Kbd>
      </TooltipContent>
    </Tooltip>
  );
}
