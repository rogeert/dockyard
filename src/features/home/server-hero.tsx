import { TriangleAlertIcon } from "lucide-react";
import { createContext, type ReactNode, use, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import {
  ServeModeSwitch,
  ServerStartStop,
  useServerControl,
} from "@/components/server-controls";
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
import {
  formatDuration,
  isRouter,
  type RequestTiming,
  servedModelId,
} from "@/domain/server";
import { endpointUrl } from "@/domain/settings";
import { useNow } from "@/lib/use-now";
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
 * The server card on Home. The root owns the chosen model and the start/stop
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

/** The card itself; the alert and other parts can sit beside it. */
export function ServerHeroCard({ children }: { children: ReactNode }) {
  return (
    <section
      aria-label="Server"
      className="flex items-center gap-5 rounded-[10px] border bg-pane px-[18px] py-4"
    >
      {children}
    </section>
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
      className="flex items-center gap-3 rounded-[10px] border border-destructive bg-destructive-soft px-3.5 py-3"
    >
      <TriangleAlertIcon className="size-5 shrink-0 text-destructive" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <strong className="font-semibold">
          llama-server stopped unexpectedly
        </strong>
        <span className="text-muted-foreground">{status.message}</span>
      </div>
      <Button
        variant="outline"
        className="h-[34px] rounded-md px-3.5"
        onClick={() => useLayout.getState().showLogs()}
      >
        View logs
      </Button>
      <Button
        className="h-[34px] rounded-md px-3.5"
        onClick={control.start}
        disabled={control.pending || control.blocker !== null}
      >
        Try again
      </Button>
    </div>
  );
}

/** The left column: everything except the stats and the big button. */
export function ServerHeroBody({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-1 flex-col gap-1.5">{children}</div>;
}

/** Mode chip, endpoint, Copy and the One model / All models switch. */
export function ServerHeroEndpoint() {
  const { control, endpoint } = useHero();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="whitespace-nowrap rounded-md bg-accent px-2 py-[3px] font-medium text-muted-foreground text-xs">
        {control.mode === "router" ? "All models" : "Single model"}
      </span>
      {endpoint ? (
        <span className="font-mono text-muted-foreground text-xs">
          {endpoint}
        </span>
      ) : null}
      {endpoint && control.status.state === "running" ? (
        <CopyButton text={endpoint} label="Copy endpoint" />
      ) : null}
      <span className="flex-1" />
      <ServeModeSwitch />
    </div>
  );
}

/** "Serving all N models", or the picker for the one model to serve. */
export function ServerHeroTitle() {
  const { control, models, choice, setChoice } = useHero();
  const items = Object.fromEntries(models.map((m) => [m.id, modelTitle(m)]));
  if (models.length === 0) {
    return (
      <h2 className="font-bold font-heading text-[22px]">No models yet</h2>
    );
  }
  if (control.mode === "router") {
    return (
      <h2 className="font-bold font-heading text-[22px] leading-[34px]">
        Serving all {models.length} {models.length === 1 ? "model" : "models"}
      </h2>
    );
  }
  return (
    <Select
      value={choice}
      items={items}
      onValueChange={(value) => {
        if (typeof value === "string") setChoice(value);
      }}
    >
      <SelectTrigger
        aria-label="Model to serve"
        className="h-[34px] w-full max-w-md self-start border-transparent bg-transparent px-1 font-bold font-heading text-[22px] hover:bg-accent"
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
      className={`text-[13px] ${failed ? "text-destructive" : "text-muted-foreground"}`}
    >
      {text}
    </p>
  );
}

/** Speed of the latest answer, requests this run and uptime. */
export function ServerHeroStats() {
  const { control, requests } = useHero();
  const { status } = control;
  const running = status.state === "running";
  const now = useNow(1000, running);
  const last = requests[0];
  return (
    <dl className="m-0 flex shrink-0 items-center gap-[26px] px-1.5">
      <Stat label="Speed">
        {running && last ? last.tokensPerSecond.toFixed(1) : "—"}
        <span className="font-normal font-sans text-[13px] text-muted-foreground">
          {" "}
          tok/s
        </span>
      </Stat>
      <Stat label="Requests">{running ? requests.length : "—"}</Stat>
      <Stat label="Uptime">
        {running ? formatDuration(now - status.readyMs) : "—"}
      </Stat>
    </dl>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="m-0 whitespace-nowrap font-heading font-semibold text-2xl tabular-nums">
        {children}
      </dd>
    </div>
  );
}

/** The big Start or Stop button. */
export function ServerHeroAction() {
  const { control } = useHero();
  return (
    <ServerStartStop
      control={control}
      size="lg"
      className="h-[50px] shrink-0 rounded-[10px] px-[22px] text-[15px]"
    />
  );
}
