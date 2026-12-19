import { useId, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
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
import {
  SectionCard,
  SectionHeading,
  SettingField,
  SettingRow,
} from "./section-card";
import { useSaveSettings, useStartNow } from "./server-actions";

type Draft = {
  contextSize: string;
  gpuLayers: string;
  parallel: string;
  threads: string;
  flashAttention: FlashAttention;
  extraArgs: string;
};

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

/** The "Launch flags" tab. */
export function FlagsPanel() {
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
    <FlagsForm
      key={JSON.stringify(settings.data.server.launch)}
      settings={settings.data}
    />
  );
}

function FlagsForm({ settings }: { settings: Settings }) {
  const saved = settings.server.launch;
  const status = useServer((s) => s.status);
  const { save, pending, error } = useSaveSettings();
  const { startIn } = useStartNow();
  const [draft, setDraft] = useState(() => toDraft(saved));
  const change = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });

  const problems = findProblems(draft);
  const launch = toLaunch(draft, saved);
  const original = toDraft(saved);
  const dirty = (Object.keys(original) as (keyof Draft)[]).some(
    (key) => original[key] !== draft[key],
  );
  const valid = Object.keys(problems).length === 0;
  const running = status.state === "running" || status.state === "starting";
  const command = formatCommand({
    mode: settings.server.mode,
    host: settings.server.host,
    port: settings.server.port,
    maxLoaded: settings.server.router.maxLoaded,
    memoryCapMib: settings.server.router.memoryCapMib,
    launch,
  });

  const apply = async (restart: boolean) => {
    const saved = await save((current) => ({
      ...current,
      server: { ...current.server, launch },
    }));
    if (restart) startIn(saved.server.mode);
  };

  return (
    <SectionCard label="Launch options">
      <SectionHeading note="Apply on restart. A model's own settings win.">
        Launch options
      </SectionHeading>
      <div className="grid grid-cols-2 gap-x-2.5 gap-y-2">
        <TextFlag
          label="Context size"
          flag="--ctx-size"
          value={draft.contextSize}
          problem={problems.contextSize}
          hint="Tokens. Blank uses the model's own."
          placeholder="Auto"
          onChange={(contextSize) => change({ contextSize })}
        />
        <TextFlag
          label="GPU layers"
          flag="--n-gpu-layers"
          value={draft.gpuLayers}
          problem={problems.gpuLayers}
          hint="auto, all or a number."
          onChange={(gpuLayers) => change({ gpuLayers })}
        />
        <TextFlag
          label="Parallel requests"
          flag="--parallel"
          value={draft.parallel}
          problem={problems.parallel}
          hint="Blank lets llama-server decide."
          placeholder="Auto"
          onChange={(parallel) => change({ parallel })}
        />
        <TextFlag
          label="CPU threads"
          flag="--threads"
          value={draft.threads}
          problem={problems.threads}
          hint="Blank lets llama-server decide."
          placeholder="Auto"
          onChange={(threads) => change({ threads })}
        />
      </div>
      <FlashField
        value={draft.flashAttention}
        onChange={(flashAttention) => change({ flashAttention })}
      />
      <TextFlag
        label="Extra arguments"
        flag="more flags"
        value={draft.extraArgs}
        mono
        hint="Passed to llama-server as written. Flags Dockyard sets itself, such as --port and --model, are refused."
        placeholder="--jinja --cache-reuse 256"
        onChange={(extraArgs) => change({ extraArgs })}
      />
      <div className="flex items-center gap-2">
        <span className="flex-1 font-semibold text-[11.5px] text-muted-foreground">
          Command preview
        </span>
        <CopyButton text={command} label="Copy the command" />
      </div>
      <CodeBlock label="Command Dockyard runs" className="text-[10.5px]">
        {command}
      </CodeBlock>
      {error ? (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {dirty ? (
          <span className="mr-auto text-muted-foreground text-xs">
            Unsaved changes
          </span>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          disabled={!dirty || pending}
          onClick={() => setDraft(toDraft(saved))}
        >
          Reset
        </Button>
        <Button
          variant={running ? "outline" : "default"}
          size="sm"
          disabled={!dirty || !valid || pending}
          onClick={() => apply(false)}
        >
          Apply
        </Button>
        {running ? (
          <Button
            size="sm"
            disabled={!valid || pending}
            onClick={() => apply(true)}
          >
            Apply and restart
          </Button>
        ) : null}
      </div>
    </SectionCard>
  );
}

function TextFlag({
  label,
  flag,
  value,
  problem,
  hint,
  placeholder,
  mono,
  onChange,
}: {
  label: string;
  flag: string;
  value: string;
  problem?: string;
  hint: string;
  placeholder?: string;
  mono?: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <SettingField
      label={label}
      htmlFor={id}
      className={mono ? "col-span-2" : undefined}
    >
      <Input
        id={id}
        value={value}
        placeholder={placeholder}
        title={`${flag}. ${hint}`}
        aria-invalid={problem !== undefined}
        aria-describedby={`${id}-hint ${id}-problem`}
        className="h-7 font-mono"
        onChange={(event) => onChange(event.target.value)}
      />
      <span id={`${id}-hint`} className="sr-only">
        {flag}. {hint}
      </span>
      {problem ? (
        <span id={`${id}-problem`} className="text-destructive text-xs">
          {problem}
        </span>
      ) : null}
    </SettingField>
  );
}

function FlashField({
  value,
  onChange,
}: {
  value: FlashAttention;
  onChange: (value: FlashAttention) => void;
}) {
  const labelId = useId();
  return (
    <SettingRow
      label={<span id={labelId}>Flash attention</span>}
      hint="Auto turns it on when the GPU supports it."
    >
      <ToggleGroup
        aria-labelledby={labelId}
        spacing={0}
        className="rounded-lg bg-rail p-0.5"
        value={[value]}
        onValueChange={(values) => {
          const next = values[0];
          if (isFlashAttention(next)) onChange(next);
        }}
      >
        {FLASH_ATTENTION.map((option) => (
          <ToggleGroupItem
            key={option}
            value={option}
            className="h-6 rounded-md px-3 font-medium text-[12.5px] capitalize aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:ring-1 aria-pressed:ring-line-strong"
          >
            {option}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </SettingRow>
  );
}
