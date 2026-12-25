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
      className="flex shrink-0 flex-wrap items-center gap-x-8 gap-y-4 rounded-xl border bg-card p-4"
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
      className="flex items-center gap-3 rounded-xl border bg-destructive-soft px-4 py-3"
    >
      <TriangleAlertIcon className="size-4 shrink-0 text-destructive" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <strong className="font-medium">
          llama-server stopped unexpectedly
        </strong>
        <span className="text-muted-foreground">{status.message}</span>
      </div>
      <Button variant="outline" onClick={() => useLayout.getState().showLogs()}>
        View logs
      </Button>
      <Button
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
  return (
    <div className="flex min-w-0 flex-1 basis-80 flex-col">{children}</div>
  );
}

/** The address with Copy, and the One model / All models switch. */
export function ServerHeroEndpoint() {
  const { endpoint } = useHero();
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {endpoint ? (
        <>
          <code className="min-w-0 truncate rounded-md bg-muted px-2 py-1 font-mono text-xs leading-5">
            {endpoint}
          </code>
          <CopyButton text={endpoint} label="Copy the address" />
        </>
      ) : null}
      <ServeModeSwitch />
    </div>
  );
}

/** "Serving all N models", or the picker for the one model to serve. */
export function ServerHeroTitle() {
  const { control, models, choice, setChoice } = useHero();
  const items = Object.fromEntries(models.map((m) => [m.id, modelTitle(m)]));
  if (models.length === 0) {
    return <h2 className="font-semibold text-base">No models yet</h2>;
  }
  if (control.mode === "router") {
    return (
      <h2 className="font-semibold text-base">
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
        className="-mx-2 h-7 w-fit max-w-full self-start bg-transparent px-2 font-semibold text-base hover:bg-muted"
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
        ? "Apps pick a model by name; it loads on the first request"
        : status.state === "running"
          ? "Requests that name another model get a 404"
          : status.state === "starting"
            ? isRouter(status)
              ? "Starting the server for all models"
              : "Loading the model into memory. Large models take a while."
            : models.length === 0
              ? "Download a model in Discover, or copy GGUF files into your models folder."
              : mode === "router"
                ? "Start it and apps can use any installed model by name"
                : "Start it and apps can reach this model");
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
  if (!running) return null;
  return (
    <dl className="m-0 flex shrink-0 items-center gap-6">
      <Stat label="Speed">
        {last ? last.tokensPerSecond.toFixed(1) : "—"}
        <span className="font-normal text-muted-foreground text-xs">
          {" "}
          tok/s
        </span>
      </Stat>
      <Stat label="Requests">{requests.length}</Stat>
      <Stat label="Uptime">{formatDuration(now - status.readyMs)}</Stat>
    </dl>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="m-0 whitespace-nowrap font-medium text-xl tabular-nums">
        {children}
      </dd>
    </div>
  );
}

/** Start or Stop. */
export function ServerHeroAction() {
  const { control } = useHero();
  return <ServerStartStop control={control} />;
}
