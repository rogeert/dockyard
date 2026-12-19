import { AppWindowIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import {
  LoadedModels,
  ServeModeSwitch,
  ServerStartStop,
  ServerStatusBadge,
  ServerUptime,
  useServerControl,
} from "@/components/server-controls";
import { Sparkline } from "@/components/sparkline";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TooltipProvider } from "@/components/ui/tooltip";
import { resolveMode } from "@/domain/appearance";
import { modelTitle } from "@/domain/models";
import { isRouter, servedModelId } from "@/domain/server";
import { endpointUrl } from "@/domain/settings";
import { readings, series } from "@/domain/system";
import { applyAppearance } from "@/lib/apply-appearance";
import { queryClient } from "@/lib/query-client";
import { hideTrayPanel, showMainWindow } from "@/lib/tauri/tray";
import { watchFocus } from "@/lib/tauri/window";
import { useSystemDark } from "@/lib/use-system-dark";
import { queryKeys } from "@/queries/keys";
import { useModelScan } from "@/queries/models";
import { useServerConnection } from "@/queries/server";
import { useSettings } from "@/queries/settings";
import { useSystemSamples } from "@/queries/system";
import { useAppearance } from "@/state/appearance";
import { useServer, useServerPrefs } from "@/state/server";
import { useSystem } from "@/state/system";

const TILES = ["cpu", "memory", "gpu", "gpuMemory"] as const;

/**
 * The small window that opens from the tray icon: the server and live usage
 * at a glance, without the main window.
 */
export function TrayPanel() {
  const [focused, setFocused] = useState(() => document.hasFocus());
  useServerConnection();
  // Sample only while the panel is open; it hides when it loses focus.
  useSystemSamples(focused);
  const mode = useAppearance((s) => s.mode);
  const accent = useAppearance((s) => s.accent);
  const palette = useAppearance((s) => s.palette);
  const shownMode = resolveMode(mode, useSystemDark());

  useEffect(() => {
    const stop = watchFocus((now) => {
      setFocused(now);
      if (now) {
        // The main window may have changed these meanwhile.
        useAppearance.persist.rehydrate();
        useServerPrefs.persist.rehydrate();
        queryClient.invalidateQueries({ queryKey: queryKeys.settings });
        queryClient.invalidateQueries({ queryKey: queryKeys.models });
      }
    });
    // A focus change before the listener was ready would otherwise be lost.
    setFocused(document.hasFocus());
    return stop;
  }, []);

  useEffect(() => {
    applyAppearance(shownMode, accent, palette);
  }, [shownMode, accent, palette]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape that closed an open dropdown is not meant for the panel.
      if (event.key === "Escape" && !event.defaultPrevented) {
        hideTrayPanel().catch(() => {});
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <TooltipProvider delay={400}>
      <main className="flex h-screen flex-col gap-3 overflow-hidden border bg-background p-3.5 text-foreground">
        <header className="flex items-center gap-2">
          <span className="font-heading font-semibold text-sm">Dockyard</span>
          <span className="flex-1" />
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Close the panel (Esc)"
            onClick={() => hideTrayPanel()}
          >
            <XIcon />
          </Button>
        </header>
        <TrayServer />
        <TrayUsage />
        <Button variant="outline" onClick={() => showMainWindow()}>
          <AppWindowIcon />
          Open Dockyard
        </Button>
      </main>
    </TooltipProvider>
  );
}

function TrayServer() {
  const scan = useModelScan();
  const settings = useSettings();
  const served = useServer((s) => s.status);
  const lastModelId = useServerPrefs((s) => s.lastModelId);
  const [picked, setPicked] = useState<string | null>(null);
  const models = (scan.data?.models ?? []).filter((m) => m.complete);
  const choice =
    picked ?? servedModelId(served) ?? lastModelId ?? models[0]?.id ?? null;
  const control = useServerControl(choice);
  const { status, mode } = control;
  const endpoint =
    status.state === "stopped"
      ? settings.data
        ? endpointUrl(settings.data.server)
        : null
      : endpointUrl(status.model);
  const items = Object.fromEntries(models.map((m) => [m.id, modelTitle(m)]));

  return (
    <section
      aria-label="Server"
      className="flex flex-col gap-2.5 rounded-[10px] border bg-pane p-3"
    >
      <div className="flex items-center gap-2">
        <ServerStatusBadge status={status} />
        <ServerUptime status={status} />
        <span className="flex-1" />
        <ServeModeSwitch />
      </div>
      {mode === "router" && models.length > 0 ? (
        status.state === "running" && isRouter(status) ? (
          <LoadedModels compact className="max-h-28 overflow-auto" />
        ) : (
          <p className="text-muted-foreground text-sm">
            Apps can use any of your {models.length} models by name.
          </p>
        )
      ) : models.length > 0 ? (
        <Select
          value={choice}
          items={items}
          onValueChange={(value) => {
            if (typeof value === "string") setPicked(value);
          }}
        >
          <SelectTrigger
            aria-label="Model to serve"
            className="w-full bg-background"
          >
            <SelectValue placeholder="Pick a model" />
          </SelectTrigger>
          <SelectContent>
            {models.map((model) => (
              <SelectItem key={model.id} value={model.id}>
                {modelTitle(model)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <p className="text-muted-foreground text-sm">
          No models yet. Open Dockyard to download one.
        </p>
      )}
      {endpoint ? (
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground text-xs">
            {endpoint}
          </span>
          <CopyButton text={endpoint} label="Copy endpoint" />
        </div>
      ) : null}
      {control.error || status.state === "crashed" ? (
        <p className="text-destructive text-xs">
          {control.error ??
            (status.state === "crashed" ? status.message : null)}
        </p>
      ) : null}
      <ServerStartStop control={control} className="w-full" />
    </section>
  );
}

function TrayUsage() {
  const history = useSystem((s) => s.history);
  const latest = history.at(-1) ?? null;
  const tiles = readings(latest).filter((r) =>
    TILES.some((key) => key === r.key),
  );
  return (
    <section aria-label="Usage" className="grid grid-cols-2 gap-2">
      {tiles.map((reading) => (
        <div
          key={reading.key}
          className="flex flex-col gap-0.5 rounded-[10px] border px-3 py-2"
        >
          <span className="text-muted-foreground text-xs">{reading.label}</span>
          <span className="font-heading font-semibold text-lg tabular-nums">
            {reading.display}
            {reading.unit ? (
              <span className="font-normal font-sans text-muted-foreground text-xs">
                {" "}
                {reading.unit}
              </span>
            ) : null}
          </span>
          {reading.value == null ? (
            <span className="truncate text-muted-foreground text-xs">
              {reading.note}
            </span>
          ) : (
            <Sparkline
              values={series(history, reading.key)}
              className="h-5 w-full"
            />
          )}
        </div>
      ))}
    </section>
  );
}
