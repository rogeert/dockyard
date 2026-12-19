import { TriangleAlertIcon } from "lucide-react";
import { createContext, type ReactNode, use, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import {
  ServeModeSwitch,
  ServerStartStop,
  ServerStatusBadge,
  ServerUptime,
  useServerControl,
} from "@/components/server-controls";
import { Shortcut } from "@/components/shortcut";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatBytes } from "@/domain/bytes";
import { type LocalModel, modelQuant, modelTitle } from "@/domain/models";
import { isRouter, type RequestTiming, servedModelId } from "@/domain/server";
import { endpointUrl } from "@/domain/settings";
import { SHORTCUTS } from "@/domain/shortcuts";
import { useModelScan } from "@/queries/models";
import { useSettings } from "@/queries/settings";
import { useLayout } from "@/state/layout";
import { useServer, useServerPrefs } from "@/state/server";

type HeroContext = {
  control: ReturnType<typeof useServerControl>;
  models: LocalModel[];
  choice: string | null;
  setChoice: (id: string) => void;
  endpoint: string | null;
  requests: RequestTiming[];
};

const HeroState = createContext<HeroContext | null>(null);

/** Reads the hero's shared state; its parts only work inside `ServerHero`. */
function useHero(): HeroContext {
  const context = use(HeroState);
  if (!context)
    throw new Error("ServerHero parts must be inside <ServerHero>.");
  return context;
}

/**
 * The server summary strip on Home. The root owns the chosen model and the start/stop
 * control; the caller arranges the parts inside it.
 */
export function ServerHero({
  requests,
  children,
}: {
  requests: RequestTiming[];
  children: ReactNode;
}) {
  const settings = useSettings();
  const scan = useModelScan();
  const served = useServer((s) => s.status);
  const lastModelId = useServerPrefs((s) => s.lastModelId);
  const [picked, setPicked] = useState<string | null>(null);
  const models = (scan.data?.models ?? []).filter((m) => m.complete);
  const choice =
    picked ?? servedModelId(served) ?? lastModelId ?? models[0]?.id ?? null;
  const control = useServerControl(choice);
  const { status } = control;
  const endpoint =
    status.state === "stopped"
      ? settings.data
        ? endpointUrl(settings.data.server)
        : null
      : endpointUrl(status.model);

  return (
    <HeroState
      value={{
        control,
        models,
        choice,
        setChoice: setPicked,
        endpoint,
        requests,
      }}
    >
      {children}
    </HeroState>
  );
}

/** The strip itself: hairline-divided cells; the alert and note sit beside it. */
export function ServerHeroCard({ children }: { children: ReactNode }) {
  return (
    <section
      aria-label="Server"
      className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-[auto_minmax(0,1.3fr)_minmax(0,1fr)_auto]"
    >
      {children}
    </section>
  );
}

function Cell({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`flex min-h-[62px] min-w-0 flex-col justify-center gap-1 bg-background px-4 py-2.5 ${className ?? ""}`}
    >
      <span className="text-muted-foreground text-xs">{label}</span>
      {children}
    </div>
  );
}

/** Shown only when llama-server crashed, with the way back. */
export function ServerHeroAlert() {
  const { control } = useHero();
  const { status } = control;
  if (status.state !== "crashed") return null;
  return (
    <div
      role="alert"
      className="flex items-center gap-3 rounded-lg border border-destructive bg-destructive-soft px-3.5 py-3"
    >
      <TriangleAlertIcon className="size-4 shrink-0 text-destructive" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <strong className="font-semibold">
          llama-server stopped unexpectedly
        </strong>
        <span className="text-muted-foreground">{status.message}</span>
      </div>
      <Button
        variant="outline"
        className="h-7 px-2.5"
        onClick={() => useLayout.getState().showLogs()}
      >
        View logs
        <Shortcut keys={SHORTCUTS.logs} />
      </Button>
      <Button
        className="h-7 px-2.5"
        onClick={control.start}
        disabled={control.pending || control.blocker !== null}
      >
        Try again
      </Button>
    </div>
  );
}

/** State, uptime and the one Start or Stop button. */
export function ServerHeroStatus() {
  const { control } = useHero();
  return (
    <Cell label="Server" className="md:min-w-[260px]">
      <div className="flex items-center gap-2.5">
        <ServerStatusBadge status={control.status} />
        <ServerUptime status={control.status} />
        <span className="flex-1" />
        <ServerStartStop control={control} className="h-7 px-2.5" />
      </div>
    </Cell>
  );
}

/** The One model / All models choice, and the model picker for one. */
export function ServerHeroMode() {
  const { control, models, choice, setChoice } = useHero();
  const items = Object.fromEntries(models.map((m) => [m.id, modelTitle(m)]));
  return (
    <Cell label="Mode">
      <div className="flex flex-wrap items-center gap-2">
        <ServeModeSwitch />
        {models.length === 0 ? (
          <span className="text-muted-foreground">No models yet</span>
        ) : control.mode === "router" ? (
          <span className="text-foreground-2">
            {models.length} {models.length === 1 ? "model" : "models"} by name
          </span>
        ) : (
          <Select
            value={choice}
            items={items}
            onValueChange={(value) => {
              if (typeof value === "string") setChoice(value);
            }}
          >
            <SelectTrigger
              aria-label="Model to serve"
              size="sm"
              className="h-7 min-w-0 max-w-[260px] flex-1 font-mono text-xs"
            >
              <SelectValue placeholder="Pick a model" />
            </SelectTrigger>
            <SelectContent>
              {models.map((model) => (
                <SelectItem key={model.id} value={model.id}>
                  <span className="flex w-full items-center gap-3">
                    <span className="flex-1 truncate">{modelTitle(model)}</span>
                    <span className="font-mono text-muted-foreground text-xs">
                      {modelQuant(model) ?? ""}
                    </span>
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {formatBytes(model.size)}
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
    </Cell>
  );
}

/** The endpoint apps use, with Copy while the server runs. */
export function ServerHeroEndpoint() {
  const { control, endpoint } = useHero();
  return (
    <Cell label="Endpoint">
      <div className="flex items-center gap-2">
        {endpoint ? (
          <span className="truncate font-mono text-[12.5px]">{endpoint}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
        {endpoint && control.status.state === "running" ? (
          <CopyButton text={endpoint} label="Copy endpoint" />
        ) : null}
      </div>
    </Cell>
  );
}

/** Requests answered this run, and the speed of the latest one. */
export function ServerHeroStats() {
  const { control, requests } = useHero();
  const running = control.status.state === "running";
  const last = requests[0];
  return (
    <Cell label="This run" className="md:min-w-[190px]">
      <div className="font-medium tabular-nums">
        {running
          ? `${requests.length.toLocaleString("en")} ${requests.length === 1 ? "request" : "requests"}`
          : "—"}
        {running && last ? (
          <span className="font-normal text-foreground-2">
            {" "}
            · {last.tokensPerSecond.toFixed(0)} tok/s
          </span>
        ) : null}
      </div>
    </Cell>
  );
}

/** One line about what the server is doing, or why it cannot start. */
export function ServerHeroNote() {
  const { control, models } = useHero();
  const { status, mode } = control;
  const routerRunning = status.state === "running" && isRouter(status);
  const failed = control.error !== null;
  const text =
    control.error ??
    (status.state === "crashed"
      ? "The server stopped. Start it again, or check the log."
      : routerRunning
        ? "Apps pick a model by name; it loads on the first request. The first answer from a model waits while it loads."
        : status.state === "running"
          ? "Apps on this computer can use the endpoint now."
          : status.state === "starting"
            ? isRouter(status)
              ? "Starting the server for all models."
              : "Loading the model into memory. Large models take a while."
            : models.length === 0
              ? "Download a model in Discover, or copy GGUF files into your models folder."
              : mode === "router"
                ? "Start the server, then apps can use any installed model by name. Models load when first asked for."
                : "Memory and GPU are free while the server is stopped.");
  return (
    <p
      className={`-mt-2 text-xs ${failed ? "text-destructive" : "text-muted-foreground"}`}
    >
      {text}
    </p>
  );
}
