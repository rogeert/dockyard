import { TriangleAlertIcon } from "lucide-react";
import {
  ServerStartStop,
  useServerControl,
} from "@/components/server-controls";
import { Button } from "@/components/ui/button";
import { isPortInUse } from "@/domain/logs";
import { formatDuration, STATUS_LABELS } from "@/domain/server";
import { MAX_PORT } from "@/domain/settings";
import { useNow } from "@/lib/use-now";
import { useSaveSettings, useSettings } from "@/queries/settings";
import { useServer } from "@/state/server";
import { useStartNow } from "./server-actions";

/** The page title, the server's state and the one button that changes it. */
export function ServerHeader() {
  const control = useServerControl();
  return (
    <>
      <div className="flex items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <h1 className="font-semibold text-2xl leading-8">Server</h1>
          <ServerStateLine />
        </div>
        <ServerStartStop control={control} />
      </div>
      {control.error ? (
        <p role="alert" className="text-destructive text-sm">
          {control.error}
        </p>
      ) : null}
      <ServerCrashAlert />
    </>
  );
}

/** "Running for 2h 14m on port 8080", or what the server is doing instead. */
function ServerStateLine() {
  const status = useServer((s) => s.status);
  const settings = useSettings();
  const running = status.state === "running";
  const now = useNow(1000, running);
  const port =
    status.state === "stopped" ? settings.data?.server.port : status.model.port;
  const where = port === undefined ? "" : ` on port ${port}`;
  return (
    <p className="text-[13px] text-muted-foreground tabular-nums">
      {/* Only a change of state is announced, not the ticking clock. */}
      <span role="status" className="sr-only">
        {STATUS_LABELS[status.state]}
      </span>
      {running
        ? `Running for ${formatDuration(now - status.readyMs)}${where}`
        : status.state === "stopped"
          ? `Stopped. It starts${where}`
          : `${STATUS_LABELS[status.state]}${where}`}
    </p>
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
      className="flex items-center gap-3 rounded-xl border bg-destructive-soft px-4 py-3 text-sm"
    >
      <TriangleAlertIcon
        aria-hidden="true"
        className="size-4 shrink-0 text-destructive"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <strong className="font-medium">The server stopped unexpectedly</strong>
        <span className="break-words">{status.message}</span>
        <span className="text-muted-foreground">
          The full output is in the log.
        </span>
      </div>
      {canMove ? (
        <Button
          variant="outline"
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
        disabled={control.pending || control.blocker !== null}
        onClick={control.start}
      >
        Try again
      </Button>
    </div>
  );
}
