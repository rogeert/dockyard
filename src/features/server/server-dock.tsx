import { CopyButton } from "@/components/copy-button";
import {
  ServerLog,
  ServerLogToggle,
  ServerStartStop,
  ServerStatusBadge,
  ServerUptime,
  useServerControl,
} from "@/components/server-controls";
import { activeModels, servedLabel } from "@/domain/server";
import { endpointUrl } from "@/domain/settings";
import { useSettings } from "@/queries/settings";
import { useLayout } from "@/state/layout";
import { useServer } from "@/state/server";

/**
 * The server docked along the bottom of the window: status, model, endpoint
 * and Start or Stop, opening upwards to the output.
 */
export function ServerDock() {
  const settings = useSettings();
  const logOpen = useLayout((s) => s.logOpen);
  const control = useServerControl();
  const { status } = control;
  const endpoint =
    status.state === "stopped"
      ? settings.data
        ? endpointUrl(settings.data.server)
        : null
      : endpointUrl(status.model);
  const loaded = activeModels(useServer((s) => s.models)).length;
  const modelName =
    status.state === "stopped"
      ? "No model loaded"
      : status.model.mode === "router"
        ? `All models, ${loaded} loaded`
        : servedLabel(status.model);

  return (
    <section aria-label="Server" className="flex shrink-0 flex-col bg-pane">
      {logOpen ? <ServerLog /> : null}
      <div className="flex h-[50px] items-center gap-3.5 border-t px-4">
        <ServerStatusBadge status={status} />
        <span className="max-w-72 truncate font-semibold">{modelName}</span>
        {endpoint ? (
          <span className="font-mono text-muted-foreground text-xs">
            {endpoint}
          </span>
        ) : null}
        {endpoint && status.state === "running" ? (
          <CopyButton text={endpoint} label="Copy endpoint" />
        ) : null}
        <ServerUptime status={status} />
        <span className="min-w-0 flex-1 truncate text-destructive text-xs">
          {control.error ??
            (status.state === "crashed" ? status.message : null)}
        </span>
        <ServerLogToggle />
        <ServerStartStop control={control} />
      </div>
    </section>
  );
}
