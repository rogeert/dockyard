import { ChevronRightIcon } from "lucide-react";
import {
  createContext,
  Fragment,
  type ReactNode,
  use,
  useId,
  useState,
} from "react";
import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  CONTEXT_CHOICES,
  choiceText,
  customStart,
  type FlagChoice,
  GPU_LAYER_CHOICES,
  PARALLEL_CHOICES,
  selectedChoice,
  THREAD_CHOICES,
} from "@/domain/flag-choices";
import { formatCommand } from "@/domain/launch";
import {
  countProblem,
  FLASH_ATTENTION,
  type FlashAttention,
  gpuLayersProblem,
  isFlashAttention,
  joinArgs,
  type LaunchOptions,
  type Settings,
  splitArgs,
} from "@/domain/settings";
import { useSettings } from "@/queries/settings";
import { useServer } from "@/state/server";
import { CodeBlock } from "./code-block";
import { FlagRow } from "./flag-group";
import { useSaveSettings, useStartNow } from "./server-actions";

type Draft = {
  contextSize: string;
  gpuLayers: string;
  parallel: string;
  threads: string;
  flashAttention: FlashAttention;
  extraArgs: string;
};

type TextField = "contextSize" | "gpuLayers" | "parallel" | "threads";

type Problems = Partial<Record<keyof Draft, string>>;

// Blank means "let llama-server decide", stored as 0.
const blankZero = (n: number) => (n === 0 ? "" : String(n));
const zeroBlank = (text: string) =>
  text.trim() === "" ? 0 : Number(text.trim());

function toDraft(launch: LaunchOptions): Draft {
  return {
    contextSize: blankZero(launch.contextSize),
    gpuLayers: launch.gpuLayers,
    parallel: blankZero(launch.parallel),
    threads: blankZero(launch.threads),
    flashAttention: launch.flashAttention,
    extraArgs: joinArgs(launch.extraArgs),
  };
}

function findProblems(draft: Draft): Problems {
  const found: Problems = {};
  const entries: [keyof Draft, string | null][] = [
    ["contextSize", countProblem(draft.contextSize, 10_000_000)],
    ["gpuLayers", gpuLayersProblem(draft.gpuLayers)],
    ["parallel", countProblem(draft.parallel, 256)],
    ["threads", countProblem(draft.threads, 1024)],
  ];
  for (const [key, problem] of entries) {
    if (problem) found[key] = problem;
  }
  return found;
}

/** The draft as launch options; a field with a problem keeps its saved value. */
function toLaunch(draft: Draft, saved: LaunchOptions): LaunchOptions {
  const problems = findProblems(draft);
  return {
    contextSize: problems.contextSize
      ? saved.contextSize
      : zeroBlank(draft.contextSize),
    gpuLayers: problems.gpuLayers
      ? saved.gpuLayers
      : draft.gpuLayers.trim().toLowerCase() || "auto",
    threads: problems.threads ? saved.threads : zeroBlank(draft.threads),
    parallel: problems.parallel ? saved.parallel : zeroBlank(draft.parallel),
    flashAttention: draft.flashAttention,
    extraArgs: splitArgs(draft.extraArgs),
  };
}

type FlagsContext = {
  draft: Draft;
  change: (patch: Partial<Draft>) => void;
  problems: Problems;
  dirty: boolean;
  valid: boolean;
  running: boolean;
  pending: boolean;
  error: string | null;
  command: string;
  apply: (restart: boolean) => Promise<void>;
  discard: () => void;
};

const FlagsState = createContext<FlagsContext | null>(null);

function useFlags(): FlagsContext {
  const context = use(FlagsState);
  if (!context) throw new Error("Flags parts must be inside <FlagsPanel>.");
  return context;
}

/**
 * The "Launch flags" tab. Loads the settings, then owns the draft; the
 * caller arranges the groups, the advanced part and the save bar.
 */
export function FlagsPanel({ children }: { children: ReactNode }) {
  const settings = useSettings();
  if (settings.isPending) {
    return <p className="text-muted-foreground text-sm">Loading settings…</p>;
  }
  if (!settings.data) {
    return (
      <p role="alert" className="text-destructive text-sm">
        {settings.error?.message ?? "The settings could not be read."}
      </p>
    );
  }
  // A new key starts the draft again from what was saved.
  return (
    <FlagsRoot
      key={JSON.stringify(settings.data.server.launch)}
      settings={settings.data}
    >
      {children}
    </FlagsRoot>
  );
}

function FlagsRoot({
  settings,
  children,
}: {
  settings: Settings;
  children: ReactNode;
}) {
  const saved = settings.server.launch;
  const status = useServer((s) => s.status);
  const { save, pending, error } = useSaveSettings();
  const { startIn } = useStartNow();
  const [draft, setDraft] = useState(() => toDraft(saved));
  // Discarding remounts the rows, so each one re-reads its option from the text.
  const [discards, setDiscards] = useState(0);

  const problems = findProblems(draft);
  const launch = toLaunch(draft, saved);
  const original = toDraft(saved);
  const dirty = (Object.keys(original) as (keyof Draft)[]).some(
    (key) => original[key] !== draft[key],
  );
  const running = status.state === "running" || status.state === "starting";
  const command = formatCommand({
    mode: settings.server.mode,
    host: settings.server.host,
    port: settings.server.port,
    maxLoaded: settings.server.router.maxLoaded,
    memoryCapMib: settings.server.router.memoryCapMib,
    launch,
    requireApiKey: settings.server.requireApiKey,
    idleUnloadMinutes: settings.general.idleUnloadMinutes,
  });

  return (
    <FlagsState
      value={{
        draft,
        change: (patch) => setDraft({ ...draft, ...patch }),
        problems,
        dirty,
        valid: Object.keys(problems).length === 0,
        running,
        pending,
        error,
        command,
        apply: async (restart) => {
          const next = await save((current) => ({
            ...current,
            server: { ...current.server, launch },
          }));
          if (restart) startIn(next.server.mode);
        },
        discard: () => {
          setDraft(toDraft(saved));
          setDiscards(discards + 1);
        },
      }}
    >
      <div className="flex max-w-3xl flex-col gap-3.5">
        <Fragment key={discards}>{children}</Fragment>
      </div>
    </FlagsState>
  );
}

export function FlagsIntro() {
  return (
    <p className="text-muted-foreground text-[13px]">
      Defaults for every model. A model&rsquo;s own launch settings win over
      these.
    </p>
  );
}

/** A flag with a short list of options and a number field behind Custom. */
export function FlagChoices({
  field,
  label,
  flag,
  description,
  choices,
  placeholder,
}: {
  field: TextField;
  label: string;
  flag: string;
  description: string;
  choices: readonly FlagChoice[];
  placeholder: string;
}) {
  const { draft, change, problems } = useFlags();
  const text = draft[field];
  const [custom, setCustom] = useState(
    () => selectedChoice(choices, text, false) === "Custom",
  );
  const selected = selectedChoice(choices, text, custom);
  const id = useId();

  return (
    <FlagRow
      label={label}
      flag={flag}
      description={description}
      problem={problems[field]}
    >
      <ToggleGroup
        aria-label={label}
        variant="outline"
        size="sm"
        spacing={0}
        value={[selected]}
        onValueChange={(values) => {
          const next = values[0];
          if (next === undefined) return;
          const value = choiceText(choices, next);
          if (value === null) {
            setCustom(true);
            change({ [field]: customStart(choices, text) });
          } else {
            setCustom(false);
            change({ [field]: value });
          }
        }}
      >
        {choices.map((choice) => (
          <ToggleGroupItem
            key={choice.label}
            value={choice.label}
            className="px-3 aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
          >
            {choice.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {selected === "Custom" ? (
        <Input
          id={id}
          aria-label={`${label}, custom value`}
          inputMode={field === "gpuLayers" ? "text" : "numeric"}
          value={text}
          placeholder={placeholder}
          aria-invalid={problems[field] !== undefined}
          className="h-8 w-24 text-right font-mono tabular-nums"
          onChange={(event) => change({ [field]: event.target.value })}
        />
      ) : null}
    </FlagRow>
  );
}

export function FlagsContext() {
  return (
    <FlagChoices
      field="contextSize"
      label="Context size"
      flag="--ctx-size"
      description="How much text a model keeps in mind. More uses more memory."
      choices={CONTEXT_CHOICES}
      placeholder="Tokens"
    />
  );
}

export function FlagsGpuLayers() {
  return (
    <FlagChoices
      field="gpuLayers"
      label="GPU layers"
      flag="--n-gpu-layers"
      description="How much of the model runs on the GPU."
      choices={GPU_LAYER_CHOICES}
      placeholder="Layers"
    />
  );
}

export function FlagsParallel() {
  return (
    <FlagChoices
      field="parallel"
      label="Parallel requests"
      flag="--parallel"
      description="Requests served at the same time."
      choices={PARALLEL_CHOICES}
      placeholder="Count"
    />
  );
}

export function FlagsThreads() {
  return (
    <FlagChoices
      field="threads"
      label="CPU threads"
      flag="--threads"
      description="Threads for work that stays on the CPU."
      choices={THREAD_CHOICES}
      placeholder="Count"
    />
  );
}

export function FlagsFlashAttention() {
  const { draft, change } = useFlags();
  return (
    <FlagRow
      label="Flash attention"
      flag="--flash-attn"
      description="Faster and leaner where the GPU supports it."
    >
      <ToggleGroup
        aria-label="Flash attention"
        variant="outline"
        size="sm"
        spacing={0}
        value={[draft.flashAttention]}
        onValueChange={(values) => {
          const next = values[0];
          if (isFlashAttention(next)) change({ flashAttention: next });
        }}
      >
        {FLASH_ATTENTION.map((option) => (
          <ToggleGroupItem
            key={option}
            value={option}
            className="px-3 capitalize aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
          >
            {option}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </FlagRow>
  );
}

/** Extra arguments and the full command, folded away until asked for. */
export function FlagsAdvanced() {
  const { draft, change, command } = useFlags();
  const id = useId();
  return (
    <Collapsible className="overflow-hidden rounded-[10px] border bg-background">
      <CollapsibleTrigger className="group flex w-full items-center gap-2 px-4 py-3 text-left font-semibold text-sm outline-none hover:bg-pane focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
        <ChevronRightIcon
          aria-hidden="true"
          className="size-4 text-muted-foreground transition-transform group-data-[panel-open]:rotate-90 motion-reduce:transition-none"
        />
        Advanced
        <span className="font-normal text-muted-foreground text-xs">
          Extra arguments and the full command
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-col gap-4 border-t px-4 py-3.5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={id} className="font-medium text-sm">
              Extra arguments
            </label>
            <Input
              id={id}
              value={draft.extraArgs}
              placeholder="--jinja --cache-reuse 256"
              aria-describedby={`${id}-hint`}
              className="font-mono"
              onChange={(event) => change({ extraArgs: event.target.value })}
            />
            <span id={`${id}-hint`} className="text-muted-foreground text-xs">
              Passed as written. Flags Dockyard sets itself, such as --port and
              --model, are refused.
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <span className="flex-1 font-medium text-sm">
                Command Dockyard runs
              </span>
              <CopyButton text={command} label="Copy the command" />
            </div>
            <CodeBlock label="Command Dockyard runs">{command}</CodeBlock>
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Appears only with unsaved changes; stays in view while the form scrolls. */
export function FlagsSaveBar() {
  const { dirty, valid, running, pending, error, apply, discard } = useFlags();
  if (!dirty && !error) return null;
  return (
    <section
      aria-label="Unsaved changes"
      className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2 rounded-[10px] border bg-popover px-4 py-2.5"
    >
      <span
        className={`mr-auto text-[13px] ${error ? "text-destructive" : ""}`}
        role={error ? "alert" : undefined}
      >
        {error ?? "You have unsaved changes."}
      </span>
      <Button variant="ghost" disabled={pending} onClick={discard}>
        Discard
      </Button>
      <Button
        variant={running ? "outline" : "default"}
        disabled={!dirty || !valid || pending}
        onClick={() => void apply(false)}
      >
        Apply
      </Button>
      {running ? (
        <Button
          disabled={!dirty || !valid || pending}
          onClick={() => void apply(true)}
        >
          Apply and restart
        </Button>
      ) : null}
    </section>
  );
}
