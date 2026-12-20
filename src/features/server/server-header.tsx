import { TriangleAlertIcon } from "lucide-react";
import {
  ServerStartStop,
  ServerStatusBadge,
  ServerUptime,
  useServerControl,
} from "@/components/server-controls";
import { Button } from "@/components/ui/button";
import { isPortInUse } from "@/domain/logs";
import { MAX_PORT } from "@/domain/settings";
import { useSaveSettings } from "@/queries/settings";
import { useServer } from "@/state/server";
import { useStartNow } from "./server-actions";

/** The page title, the server's state and the one button that changes it. */
export function ServerHeader() {
  const status = useServer((s) => s.status);
  const control = useServerControl();
  return (
    <>
      <div className="flex items-center gap-2.5">
        <h1 className="font-extrabold text-3xl tracking-tight">Server</h1>
        <ServerStatusBadge status={status} />
        <ServerUptime status={status} />
        <span className="flex-1" />
        <ServerStartStop control={control} size="lg" />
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
      className="flex items-center gap-3 rounded-[10px] border border-destructive/30 bg-destructive-soft px-3.5 py-3 text-sm"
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
          size="lg"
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
        size="lg"
        disabled={control.pending || control.blocker !== null}
        onClick={control.start}
      >
        Try again
      </Button>
    </div>
  );
}
