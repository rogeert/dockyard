import { FolderOpenIcon } from "lucide-react";
import {
  createContext,
  type FormEvent,
  type ReactNode,
  use,
  useId,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  ALL_INTERFACES_HOST,
  countProblem,
  FLASH_ATTENTION,
  type FlashAttention,
  gpuLayersProblem,
  isFlashAttention,
  isLoopback,
  joinArgs,
  LOOPBACK_HOST,
  MAX_LOADED_LIMIT,
  memoryCapProblem,
  portProblem,
  type ServeMode,
  type Settings,
  splitArgs,
} from "@/domain/settings";
import { pickFolder } from "@/lib/tauri/settings";
import { useUpdateSettings } from "@/queries/settings";
import { SettingsRow } from "./settings-layout";

type Draft = {
  modelsDir: string;
  host: string;
  port: string;
  mode: ServeMode;
  maxLoaded: string;
  /** In GB; blank means no cap. */
  memoryCap: string;
  contextSize: string;
  gpuLayers: string;
  threads: string;
  parallel: string;
  flashAttention: FlashAttention;
  extraArgs: string;
};

type Problems = Partial<Record<keyof Draft, string>>;

type SettingsFormContextValue = {
  draft: Draft;
  setDraft: (change: Partial<Draft>) => void;
  problems: Problems;
  portError: string | null;
  dirty: boolean;
  saving: boolean;
  saveError: string | null;
  reset: () => void;
};

const SettingsFormContext = createContext<SettingsFormContextValue | null>(
  null,
);

function useSettingsForm(): SettingsFormContextValue {
  const context = use(SettingsFormContext);
  if (!context) {
    throw new Error("SettingsForm parts must be inside <SettingsForm>.");
  }
  return context;
}

// Blank means "let llama-server decide", stored as 0.
const blankZero = (n: number) => (n === 0 ? "" : String(n));
const zeroBlank = (text: string) =>
  text.trim() === "" ? 0 : Number(text.trim());

function toDraft(settings: Settings): Draft {
  const launch = settings.server.launch;
  return {
    modelsDir: settings.modelsDir,
    host: settings.server.host,
    port: String(settings.server.port),
    mode: settings.server.mode,
    maxLoaded: String(settings.server.router.maxLoaded),
    memoryCap:
      settings.server.router.memoryCapMib === 0
        ? ""
        : String(
            Math.round((settings.server.router.memoryCapMib / 1024) * 10) / 10,
          ),
    contextSize: blankZero(launch.contextSize),
    gpuLayers: launch.gpuLayers,
    threads: blankZero(launch.threads),
    parallel: blankZero(launch.parallel),
    flashAttention: launch.flashAttention,
    extraArgs: joinArgs(launch.extraArgs),
  };
}

function findProblems(draft: Draft): Problems {
  const problems: Problems = {};
  const entries: [keyof Draft, string | null][] = [
    ["port", portProblem(draft.port)],
    [
      "maxLoaded",
      draft.maxLoaded.trim() === "" || Number(draft.maxLoaded) < 1
        ? `Enter a number from 1 to ${MAX_LOADED_LIMIT}.`
        : countProblem(draft.maxLoaded, MAX_LOADED_LIMIT),
    ],
    ["memoryCap", memoryCapProblem(draft.memoryCap)],
    ["contextSize", countProblem(draft.contextSize, 10_000_000)],
    ["gpuLayers", gpuLayersProblem(draft.gpuLayers)],
    ["threads", countProblem(draft.threads, 1024)],
    ["parallel", countProblem(draft.parallel, 256)],
  ];
  for (const [key, problem] of entries) {
    if (problem) problems[key] = problem;
  }
  return problems;
}

function toSettings(draft: Draft): Settings {
  return {
    modelsDir: draft.modelsDir,
    server: {
      host: draft.host,
      port: Number(draft.port.trim()),
      mode: draft.mode,
      router: {
        maxLoaded: Number(draft.maxLoaded.trim()),
        memoryCapMib:
          draft.memoryCap.trim() === ""
            ? 0
            : Math.round(Number(draft.memoryCap.trim()) * 1024),
      },
      launch: {
        contextSize: zeroBlank(draft.contextSize),
        gpuLayers: draft.gpuLayers.trim().toLowerCase(),
        threads: zeroBlank(draft.threads),
        parallel: zeroBlank(draft.parallel),
        flashAttention: draft.flashAttention,
        extraArgs: splitArgs(draft.extraArgs),
      },
    },
  };
}

/**
 * Owns the editable copy of the settings. Give it a `key` that changes when
 * the saved settings change, so the draft starts again from them.
 */
export function SettingsForm({
  settings,
  children,
}: {
  settings: Settings;
  children: ReactNode;
}) {
  const saved = toDraft(settings);
  const [draft, setDraftState] = useState(saved);
  const update = useUpdateSettings();

  const problems = findProblems(draft);
  const portError = problems.port ?? null;
  const invalid = Object.keys(problems).length > 0;
  const dirty = JSON.stringify(toSettings(draft)) !== JSON.stringify(settings);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!dirty || invalid || update.isPending) return;
    update.mutate(toSettings(draft));
  };

  const value: SettingsFormContextValue = {
    draft,
    setDraft: (change) => setDraftState((d) => ({ ...d, ...change })),
    problems,
    portError,
    dirty,
    saving: update.isPending,
    saveError: update.error?.message ?? null,
    reset: () => {
      setDraftState(saved);
      update.reset();
    },
  };

  return (
    <SettingsFormContext value={value}>
      <form onSubmit={onSubmit} className="flex flex-col gap-8">
        {children}
      </form>
    </SettingsFormContext>
  );
}

export function SettingsFormModelsFolder() {
  const { draft, setDraft } = useSettingsForm();
  const id = useId();

  const choose = async () => {
    const folder = await pickFolder(draft.modelsDir);
    if (folder) setDraft({ modelsDir: folder });
  };

  return (
    <SettingsRow
      label="Models folder"
      htmlFor={id}
      hintId={`${id}-hint`}
      hint="Downloads go here, and Dockyard only ever deletes files inside it. It is created when you save if it does not exist."
    >
      <div className="flex gap-2">
        <Input
          id={id}
          value={draft.modelsDir}
          readOnly
          className="font-mono text-xs"
          aria-describedby={`${id}-hint`}
        />
        <Button type="button" variant="outline" onClick={choose}>
          <FolderOpenIcon />
          Choose…
        </Button>
      </div>
    </SettingsRow>
  );
}

export function SettingsFormServer() {
  const { draft, setDraft, portError } = useSettingsForm();
  const portId = useId();
  const networkId = useId();
  const shared = !isLoopback(draft.host);

  return (
    <>
      <SettingsRow
        label="Port"
        htmlFor={portId}
        hintId={`${portId}-hint`}
        hintTone={portError ? "error" : "muted"}
        hint={portError ?? "llama-server listens on this port."}
      >
        <Input
          id={portId}
          inputMode="numeric"
          value={draft.port}
          onChange={(event) => setDraft({ port: event.target.value })}
          aria-invalid={portError ? true : undefined}
          aria-describedby={`${portId}-hint`}
          className="w-32 font-mono tabular-nums"
        />
      </SettingsRow>
      <SettingsRow
        label="Network"
        htmlFor={networkId}
        hintId={`${networkId}-hint`}
        hint={
          shared
            ? `Listening on ${draft.host}. Anyone on your network can use the server, without a password.`
            : `Listening on ${draft.host}. Only this computer can use the server.`
        }
      >
        <div className="flex items-center gap-3 pt-1.5">
          <Switch
            id={networkId}
            checked={shared}
            onCheckedChange={(checked) =>
              setDraft({ host: checked ? ALL_INTERFACES_HOST : LOOPBACK_HOST })
            }
            aria-describedby={`${networkId}-hint`}
          />
          <span className="text-sm">Allow other devices to connect</span>
        </div>
      </SettingsRow>
    </>
  );
}

const MODE_HINTS: Record<ServeMode, string> = {
  single:
    "You pick one model in Dockyard and the server runs only that one. Apps get it whatever name they send.",
  router:
    "Apps pick any installed model by name in the request's model field. It loads on the first request, which then waits while it loads.",
};

/** Whether apps pick the model, and how much stays loaded when they do. */
export function SettingsFormModels() {
  const { draft, setDraft, problems } = useSettingsForm();
  const maxId = useId();
  const capId = useId();
  return (
    <>
      <SettingsRow label="Models offered" hint={MODE_HINTS[draft.mode]}>
        <ToggleGroup
          aria-label="Models offered"
          variant="outline"
          spacing={0}
          value={[draft.mode]}
          onValueChange={(values) => {
            const next = values[0];
            if (next === "single" || next === "router")
              setDraft({ mode: next });
          }}
        >
          <ToggleGroupItem
            value="single"
            className="px-4 aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
          >
            One model
          </ToggleGroupItem>
          <ToggleGroupItem
            value="router"
            className="px-4 aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
          >
            All models
          </ToggleGroupItem>
        </ToggleGroup>
      </SettingsRow>
      {draft.mode === "router" ? (
        <>
          <SettingsRow
            label="Models kept loaded"
            htmlFor={maxId}
            hintId={`${maxId}-hint`}
            hintTone={problems.maxLoaded ? "error" : "muted"}
            hint={
              problems.maxLoaded ??
              "When an app asks for one more, the model used least recently is unloaded. A model answering a request is never unloaded."
            }
          >
            <Input
              id={maxId}
              inputMode="numeric"
              value={draft.maxLoaded}
              onChange={(event) => setDraft({ maxLoaded: event.target.value })}
              aria-invalid={problems.maxLoaded ? true : undefined}
              aria-describedby={`${maxId}-hint`}
              className="w-24 font-mono tabular-nums"
            />
          </SettingsRow>
          <SettingsRow
            label="GPU memory cap"
            htmlFor={capId}
            hintId={`${capId}-hint`}
            hintTone={problems.memoryCap ? "error" : "muted"}
            hint={
              problems.memoryCap ??
              "The most GPU memory loaded models may use, in GB. Models are unloaded to stay under it; one model bigger than the cap still loads. Blank means no cap. Needs an NVIDIA GPU for now."
            }
          >
            <div className="flex items-center gap-2">
              <Input
                id={capId}
                inputMode="decimal"
                value={draft.memoryCap}
                placeholder="No cap"
                onChange={(event) =>
                  setDraft({ memoryCap: event.target.value })
                }
                aria-invalid={problems.memoryCap ? true : undefined}
                aria-describedby={`${capId}-hint`}
                className="w-24 font-mono tabular-nums"
              />
              <span className="text-muted-foreground text-sm">GB</span>
            </div>
          </SettingsRow>
        </>
      ) : null}
    </>
  );
}

export function SettingsFormActions() {
  const { dirty, problems, saving, saveError, reset } = useSettingsForm();
  const invalid = Object.keys(problems).length > 0;
  return (
    <div className="flex flex-col gap-2 border-t pt-5">
      <div className="flex gap-2">
        <Button type="submit" disabled={!dirty || invalid || saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={reset}
          disabled={!dirty || saving}
        >
          Discard changes
        </Button>
      </div>
      {saveError ? (
        <p role="alert" className="text-destructive text-sm">
          {saveError}
        </p>
      ) : null}
    </div>
  );
}

const FLASH_LABELS: Record<FlashAttention, string> = {
  auto: "Auto",
  on: "On",
  off: "Off",
};

/** How llama-server runs a model. Applies the next time the server starts. */
export function SettingsFormLaunch() {
  const { draft, setDraft, problems } = useSettingsForm();
  const ids = {
    context: useId(),
    gpu: useId(),
    parallel: useId(),
    threads: useId(),
    extra: useId(),
  };
  const field = (
    key: "contextSize" | "gpuLayers" | "parallel" | "threads",
    id: string,
    label: string,
    hint: string,
    placeholder: string,
  ) => (
    <SettingsRow
      label={label}
      htmlFor={id}
      hintId={`${id}-hint`}
      hintTone={problems[key] ? "error" : "muted"}
      hint={problems[key] ?? hint}
    >
      <Input
        id={id}
        value={draft[key]}
        placeholder={placeholder}
        onChange={(event) => setDraft({ [key]: event.target.value })}
        aria-invalid={problems[key] ? true : undefined}
        aria-describedby={`${id}-hint`}
        className="w-40 font-mono tabular-nums"
      />
    </SettingsRow>
  );

  return (
    <>
      {field(
        "contextSize",
        ids.context,
        "Context size",
        "Tokens the model can see at once. Blank uses what the model was trained with, which can need a lot of memory.",
        "From the model",
      )}
      {field(
        "gpuLayers",
        ids.gpu,
        "GPU layers",
        "auto fits what the GPU can hold, all puts every layer on it, or give a number.",
        "auto",
      )}
      <SettingsRow
        label="Flash attention"
        hint="Faster and lighter on memory where the GPU supports it."
      >
        <ToggleGroup
          aria-label="Flash attention"
          variant="outline"
          spacing={0}
          value={[draft.flashAttention]}
          onValueChange={(values) => {
            const next = values[0];
            if (isFlashAttention(next)) setDraft({ flashAttention: next });
          }}
        >
          {FLASH_ATTENTION.map((value) => (
            <ToggleGroupItem
              key={value}
              value={value}
              className="px-4 aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
            >
              {FLASH_LABELS[value]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </SettingsRow>
      {field(
        "parallel",
        ids.parallel,
        "Requests at once",
        "How many requests the server answers in parallel. Blank lets llama-server decide.",
        "Automatic",
      )}
      {field(
        "threads",
        ids.threads,
        "CPU threads",
        "Blank lets llama-server decide.",
        "Automatic",
      )}
      <SettingsRow
        label="Extra arguments"
        htmlFor={ids.extra}
        hintId={`${ids.extra}-hint`}
        hint="Passed to llama-server as written; use quotes around values with spaces. Dockyard sets the model, host and port itself. Changes apply the next time the server starts."
      >
        <Input
          id={ids.extra}
          value={draft.extraArgs}
          placeholder="--temp 0.7"
          onChange={(event) => setDraft({ extraArgs: event.target.value })}
          aria-describedby={`${ids.extra}-hint`}
          className="font-mono text-xs"
        />
      </SettingsRow>
    </>
  );
}
