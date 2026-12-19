import { RotateCwIcon, SquareIcon, TriangleAlertIcon } from "lucide-react";
import {
  ServerStartStop,
  ServerStatusBadge,
  ServerUptime,
  useServerControl,
} from "@/components/server-controls";
import { Shortcut } from "@/components/shortcut";
import { Button } from "@/components/ui/button";
import { isPortInUse } from "@/domain/logs";
import { MAX_PORT } from "@/domain/settings";
import { SHORTCUTS } from "@/domain/shortcuts";
import { useServer } from "@/state/server";
import { useSaveSettings, useStartNow } from "./server-actions";

/** The server's state as a pill, with how long it has been up. */
export function ServerStatePill() {
  const status = useServer((s) => s.status);
  return (
    <span className="flex items-center gap-2">
      <ServerStatusBadge status={status} />
      <ServerUptime status={status} />
    </span>
  );
}

/** Restart and Stop while the server runs; Start (or its reason not to) otherwise. */
export function ServerActions() {
  const control = useServerControl();
  const live =
    control.status.state === "running" || control.status.state === "starting";
  if (!live) return <ServerStartStop control={control} size="sm" />;
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={control.pending || control.blocker !== null}
        onClick={control.start}
      >
        <RotateCwIcon />
        Restart
      </Button>
      <Button
        variant="outline"
        size="sm"
        aria-keyshortcuts="Control+. Meta+."
        // Stop stays available during a pending switch: Rust cancels it.
        onClick={control.stop}
      >
        <SquareIcon className="text-destructive" />
        Stop
        <Shortcut keys={SHORTCUTS.stopServer} />
      </Button>
    </>
  );
}

/** What went wrong with the last start or stop, and why the server crashed. */
export function ServerAlerts() {
  const control = useServerControl();
  return (
    <>
      {control.error ? (
        <p
          role="alert"
          className="border-b px-5 py-2 text-destructive text-[13px]"
        >
          {control.error}
        </p>
      ) : null}
      <ServerCrashAlert />
    </>
  );
}

/** Says why the server stopped by itself, with the likely fix one click away. */
function ServerCrashAlert() {
  const status = useServer((s) => s.status);
  const control = useServerControl();
  const { save, pending } = useSaveSettings();
  const { startIn } = useStartNow();
  if (status.state !== "crashed") return null;

  const port = status.model.port;
  const taken = isPortInUse(status.message);
  const canMove = taken && port < MAX_PORT;

  return (
    <div
      role="alert"
      className="flex items-center gap-3 border-b bg-destructive-soft px-5 py-3 text-[13px]"
    >
      <TriangleAlertIcon
        aria-hidden="true"
        className="size-4 shrink-0 text-destructive"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <strong className="font-semibold">
          The server stopped unexpectedly
        </strong>
        <span className="break-words">{status.message}</span>
        <span className="text-muted-foreground">
          The full output is in the log.
        </span>
      </div>
      {canMove ? (
        <Button
          variant="outline"
          size="sm"
          disabled={pending || control.pending}
          onClick={async () => {
            const saved = await save((current) => ({
              ...current,
              server: { ...current.server, port: port + 1 },
            }));
            startIn(saved.server.mode);
          }}
        >
          Use port {port + 1}
        </Button>
      ) : null}
      <Button
        size="sm"
        disabled={control.pending || control.blocker !== null}
        onClick={control.start}
      >
        Try again
      </Button>
    </div>
  );
}
