import { MinusIcon, PlusIcon } from "lucide-react";
import { useId, useState } from "react";
import { useServerControl } from "@/components/server-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatBytes } from "@/domain/bytes";
import { modelQuant, modelTitle } from "@/domain/models";
import {
  MAX_LOADED_LIMIT,
  memoryCapProblem,
  type ServeMode,
} from "@/domain/settings";
import { useModelScan } from "@/queries/models";
import { useStartServer } from "@/queries/server";
import { useSaveSettings, useSettings } from "@/queries/settings";
import { useServer, useServerPrefs } from "@/state/server";
import { OptionCard, OptionCardGroup } from "./option-card";
import { SectionCard, SectionHeading } from "./section-card";
import { useStartNow } from "./server-actions";
import {
  ServerModels,
  ServerModelsHeading,
  ServerModelsTable,
} from "./server-models";

/** The "Models and mode" tab. */
export function ModePanel() {
  const settings = useSettings();
  const mode: ServeMode = settings.data?.server.mode ?? "single";
  return (
    <div className="flex flex-col gap-3.5">
      <ModeChoice mode={mode} loaded={settings.data !== undefined} />
      <ServerModels mode={mode}>
        <ServerModelsHeading />
        <ServerModelsTable />
      </ServerModels>
    </div>
  );
}

function ModeChoice({ mode, loaded }: { mode: ServeMode; loaded: boolean }) {
  const status = useServer((s) => s.status);
  const { save, pending, error } = useSaveSettings();
  const { startIn } = useStartNow();
  const [note, setNote] = useState<string | null>(null);
  const live = status.state === "running" || status.state === "starting";

  const choose = async (value: string) => {
    if (value !== "single" && value !== "router") return;
    if (value === mode) return;
    const saved = await save((current) => ({
      ...current,
      server: { ...current.server, mode: value },
    }));
    if (!live) {
      setNote(null);
      return;
    }
    // Starting again replaces the running server with the new mode.
    setNote(
      startIn(saved.server.mode)
        ? null
        : "Saved. Pick a model below, then start the server.",
    );
  };

  return (
    <SectionCard label="How apps pick a model">
      <SectionHeading note="Switching restarts the server.">
        How apps pick a model
      </SectionHeading>
      <OptionCardGroup
        label="How apps pick a model"
        value={mode}
        disabled={!loaded || pending}
        onValueChange={choose}
      >
        <OptionCard
          value="router"
          title="All models"
          description="Apps name the model in each request and Dockyard loads it on demand."
        />
        <OptionCard
          value="single"
          title="Single model"
          description="One model stays loaded. Requests that name another model get a 404."
        />
      </OptionCardGroup>
      {error ? (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
      {note ? <p className="text-muted-foreground text-xs">{note}</p> : null}
      {loaded ? (
        mode === "router" ? (
          <RouterLimits />
        ) : (
          <SingleModelPicker />
        )
      ) : null}
    </SectionCard>
  );
}

function RouterLimits() {
  const settings = useSettings();
  const { save, pending } = useSaveSettings();
  const labelId = useId();
  const maxLoaded = settings.data?.server.router.maxLoaded ?? 1;
  const capMib = settings.data?.server.router.memoryCapMib ?? 0;

  const setMax = (next: number) => {
    const clamped = Math.min(MAX_LOADED_LIMIT, Math.max(1, next));
    if (clamped === maxLoaded) return;
    void save((current) => ({
      ...current,
      server: {
        ...current.server,
        router: { ...current.server.router, maxLoaded: clamped },
      },
    }));
  };

  return (
    <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
      <div className="flex items-center gap-2.5 text-sm">
        <span id={labelId} className="font-medium">
          Keep at most
        </span>
        <fieldset
          aria-labelledby={labelId}
          className="m-0 flex items-center overflow-hidden rounded-md border p-0"
        >
          <Button
            variant="ghost"
            size="icon"
            className="rounded-none"
            aria-label="One fewer model"
            disabled={pending || maxLoaded <= 1}
            onClick={() => setMax(maxLoaded - 1)}
          >
            <MinusIcon />
          </Button>
          <output
            aria-live="polite"
            className="w-9 text-center font-semibold tabular-nums"
          >
            {maxLoaded}
          </output>
          <Button
            variant="ghost"
            size="icon"
            className="rounded-none"
            aria-label="One more model"
            disabled={pending || maxLoaded >= MAX_LOADED_LIMIT}
            onClick={() => setMax(maxLoaded + 1)}
          >
            <PlusIcon />
          </Button>
        </fieldset>
        <span>models loaded</span>
      </div>
      <MemoryCapField key={capMib} capMib={capMib} />
      <p className="basis-full text-muted-foreground text-xs">
        At the limit, the least recently used model is unloaded first.
      </p>
    </div>
  );
}

const toGb = (mib: number) =>
  mib === 0 ? "" : String(Math.round((mib / 1024) * 10) / 10);

/** GPU memory cap in GB. Saved when the field is left or Enter is pressed. */
function MemoryCapField({ capMib }: { capMib: number }) {
  const { save, pending } = useSaveSettings();
  const [text, setText] = useState(toGb(capMib));
  const id = useId();
  const problem = memoryCapProblem(text);

  const commit = () => {
    if (problem || text.trim() === toGb(capMib)) return;
    const mib = text.trim() === "" ? 0 : Math.round(Number(text.trim()) * 1024);
    void save((current) => ({
      ...current,
      server: {
        ...current.server,
        router: { ...current.server.router, memoryCapMib: mib },
      },
    }));
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2.5 text-sm">
        <label htmlFor={id} className="font-medium">
          GPU memory cap
        </label>
        <Input
          id={id}
          inputMode="decimal"
          value={text}
          placeholder="None"
          disabled={pending}
          aria-invalid={problem !== null}
          aria-describedby={`${id}-note`}
          className="h-8 w-20 text-right tabular-nums"
          onChange={(event) => setText(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
          }}
        />
        <span>GB</span>
      </div>
      <span
        id={`${id}-note`}
        className={`text-xs ${problem ? "text-destructive" : "text-muted-foreground"}`}
      >
        {problem ?? "Blank means no cap. Needs an NVIDIA GPU for now."}
      </span>
    </div>
  );
}

function SingleModelPicker() {
  const scan = useModelScan();
  const control = useServerControl();
  const status = useServer((s) => s.status);
  const start = useStartServer();
  const setLast = useServerPrefs((s) => s.setLastModelId);
  const live = status.state === "running" || status.state === "starting";
  const models = (scan.data?.models ?? []).filter((m) => m.complete);
  const items = models.map((m) => ({ value: m.id, label: modelTitle(m) }));
  const chosen = control.target?.complete ? control.target.id : null;

  return (
    <div className="flex flex-wrap items-center gap-2.5 text-sm">
      <span className="font-medium">Model</span>
      <Select
        value={chosen}
        items={items}
        disabled={models.length === 0}
        onValueChange={(id) => {
          if (typeof id !== "string") return;
          // Picking while running swaps the model; stopped, it is remembered
          // for the next start.
          if (live) start.mutate(id);
          else setLast(id);
        }}
      >
        <SelectTrigger aria-label="Model to serve" className="h-8 min-w-64">
          <SelectValue
            placeholder={
              models.length === 0 ? "No models installed" : "Pick a model"
            }
          />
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
      <span className="text-muted-foreground text-xs">
        {live
          ? "Picking another model restarts the server."
          : "Used the next time the server starts."}
      </span>
    </div>
  );
}
