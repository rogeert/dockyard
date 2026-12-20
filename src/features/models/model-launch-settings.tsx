import { AlertTriangleIcon, CheckIcon } from "lucide-react";
import { createContext, type ReactNode, use, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { LocalModel } from "@/domain/models";
import { modelTitle } from "@/domain/models";
import {
  draftProblems,
  draftToPreset,
  EMPTY_DRAFT,
  MAX_PRESET_CONTEXT,
  MAX_PRESET_TOP_K,
  type PresetDraft,
  type PresetField,
  presetToDraft,
  SAMPLING_DEFAULTS,
  samePreset,
} from "@/domain/preset-form";
import {
  isPresetEmpty,
  type LaunchOptions,
  type ModelPreset,
  presetFor,
  type Settings,
  withPreset,
} from "@/domain/settings";
import { usePatchSettings, useSettings } from "@/queries/settings";

type Mode = "defaults" | "custom";

const MODES: { value: Mode; label: string }[] = [
  { value: "defaults", label: "Server defaults" },
  { value: "custom", label: "Custom" },
];

type FieldSpec = {
  field: PresetField;
  label: string;
  hint: string;
  placeholder: (launch: LaunchOptions) => string;
};

const FIELDS: FieldSpec[] = [
  {
    field: "contextSize",
    label: "Context size",
    hint: `Tokens, up to ${MAX_PRESET_CONTEXT.toLocaleString("en")}`,
    placeholder: (launch) =>
      launch.contextSize > 0 ? String(launch.contextSize) : "Model default",
  },
  {
    field: "gpuLayers",
    label: "GPU layers",
    hint: "auto, all, or a number; 0 is CPU only",
    placeholder: (launch) => launch.gpuLayers,
  },
  {
    field: "temperature",
    label: "Temperature",
    hint: "0 to 2",
    placeholder: () => SAMPLING_DEFAULTS.temperature,
  },
  {
    field: "topP",
    label: "Top P",
    hint: "0 to 1",
    placeholder: () => SAMPLING_DEFAULTS.topP,
  },
  {
    field: "topK",
    label: "Top K",
    hint: `0 turns it off, up to ${MAX_PRESET_TOP_K.toLocaleString("en")}`,
    placeholder: () => SAMPLING_DEFAULTS.topK,
  },
  {
    field: "minP",
    label: "Min P",
    hint: "0 to 1",
    placeholder: () => SAMPLING_DEFAULTS.minP,
  },
];

type LaunchSettingsContextValue = {
  model: LocalModel;
  launch: LaunchOptions;
  mode: Mode;
  setMode: (mode: Mode) => void;
  draft: PresetDraft;
  setField: (field: PresetField, value: string) => void;
  problems: Partial<Record<PresetField, string>>;
  hasSaved: boolean;
  dirty: boolean;
  invalid: boolean;
  /** Saving makes the router reload the model, cutting a request in flight. */
  reloadsOnSave: boolean;
  justSaved: boolean;
  saving: boolean;
  error: string | null;
  save: () => void;
  reset: () => void;
};

const LaunchSettingsContext = createContext<LaunchSettingsContextValue | null>(
  null,
);

function useLaunchSettings(): LaunchSettingsContextValue {
  const context = use(LaunchSettingsContext);
  if (!context) {
    throw new Error("LaunchSettings parts must be inside <LaunchSettings>.");
  }
  return context;
}

/**
 * Owns the draft of one model's launch settings. Mount it with `key` set to
 * the model's id so a different model starts from its own saved values.
 */
export function LaunchSettings({
  model,
  settings,
  reloadsOnSave,
  children,
}: {
  model: LocalModel;
  settings: Settings;
  reloadsOnSave: boolean;
  children: ReactNode;
}) {
  const saved = presetFor(settings, model.id);
  const hasSaved = !isPresetEmpty(saved);
  const [mode, setModeState] = useState<Mode>(hasSaved ? "custom" : "defaults");
  const [draft, setDraft] = useState<PresetDraft>(() => presetToDraft(saved));
  const [justSaved, setJustSaved] = useState(false);
  const patch = usePatchSettings();

  const problems = mode === "custom" ? draftProblems(draft) : {};
  const invalid = Object.keys(problems).length > 0;
  const wanted = mode === "custom" ? draftToPreset(draft) : {};
  const dirty = !samePreset(wanted, saved);

  const commit = (preset: ModelPreset | null) => {
    setJustSaved(false);
    patch.mutate((current) => withPreset(current, model.id, preset), {
      onSuccess: () => setJustSaved(true),
    });
  };

  return (
    <LaunchSettingsContext
      value={{
        model,
        launch: settings.server.launch,
        mode,
        setMode: (next) => {
          setModeState(next);
          setJustSaved(false);
        },
        draft,
        setField: (field, value) => {
          setDraft((current) => ({ ...current, [field]: value }));
          setJustSaved(false);
        },
        problems,
        hasSaved,
        dirty,
        invalid,
        reloadsOnSave,
        justSaved,
        saving: patch.isPending,
        error: patch.error?.message ?? null,
        save: () => commit(mode === "custom" ? wanted : null),
        reset: () => {
          setDraft(EMPTY_DRAFT);
          setModeState("defaults");
          commit(null);
        },
      }}
    >
      <section
        aria-label={`Launch settings for ${modelTitle(model)}`}
        className="flex flex-col gap-4 rounded-[10px] border p-4"
      >
        {children}
      </section>
    </LaunchSettingsContext>
  );
}

/** Title, a one-line explanation and the Server defaults or Custom switch. */
export function LaunchSettingsHeader() {
  const { mode, setMode, hasSaved } = useLaunchSettings();
  return (
    <div className="flex items-center gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h3 className="font-bold text-sm">Launch settings</h3>
        <p className="text-muted-foreground text-xs">
          {mode === "custom"
            ? "This model uses its own values. Blank fields use the server's."
            : hasSaved
              ? "Switch to the server's values and save to drop this model's own."
              : "This model uses the values from the server."}
        </p>
      </div>
      <ToggleGroup
        aria-label="Launch settings for this model"
        variant="outline"
        value={[mode]}
        onValueChange={(values) => {
          const next = MODES.find((m) => m.value === values[0]);
          if (next) setMode(next.value);
        }}
      >
        {MODES.map((m) => (
          <ToggleGroupItem
            key={m.value}
            value={m.value}
            className="h-7 px-3 text-xs aria-pressed:border-primary aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
          >
            {m.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

/** The six values. Read-only and showing the inherited ones in Server defaults. */
export function LaunchSettingsFields() {
  const { mode, launch, draft, setField, problems } = useLaunchSettings();
  const base = useId();
  const custom = mode === "custom";
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-x-4 gap-y-3.5">
      {FIELDS.map((spec) => {
        const id = `${base}-${spec.field}`;
        const problem = problems[spec.field];
        const inherited = spec.placeholder(launch);
        return (
          <div key={spec.field} className="flex flex-col gap-1.5">
            <Label htmlFor={id} className="text-muted-foreground text-xs">
              {spec.label}
            </Label>
            <Input
              id={id}
              value={custom ? draft[spec.field] : inherited}
              readOnly={!custom}
              placeholder={custom ? inherited : undefined}
              inputMode={spec.field === "gpuLayers" ? "text" : "decimal"}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={problem ? true : undefined}
              aria-describedby={`${id}-hint`}
              onChange={(event) => setField(spec.field, event.target.value)}
              className={`h-8 font-mono ${custom ? "" : "bg-pane text-muted-foreground"}`}
            />
            <p
              id={`${id}-hint`}
              className={`text-[11px] leading-snug ${problem ? "text-destructive" : "text-muted-foreground"}`}
              role={problem ? "alert" : undefined}
            >
              {problem ?? spec.hint}
            </p>
          </div>
        );
      })}
    </div>
  );
}

/** Save and Reset, the "next load" note and the reload warning. */
export function LaunchSettingsFooter() {
  const {
    model,
    dirty,
    invalid,
    hasSaved,
    reloadsOnSave,
    justSaved,
    saving,
    error,
    save,
    reset,
  } = useLaunchSettings();
  return (
    <div className="flex flex-col gap-2.5 border-t pt-3.5">
      {dirty && reloadsOnSave ? (
        <p
          role="status"
          className="flex items-start gap-2 text-warning text-xs leading-snug"
        >
          <AlertTriangleIcon className="mt-px size-3.5 shrink-0" />
          {modelTitle(model)} is loaded. Saving reloads it, and a request in
          progress will be cut off.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-2.5">
        <p className="min-w-0 flex-1 text-muted-foreground text-xs">
          {justSaved ? (
            <span className="inline-flex items-center gap-1 text-success">
              <CheckIcon className="size-3.5" /> Saved.
            </span>
          ) : null}{" "}
          Changes apply the next time this model loads.
        </p>
        {hasSaved ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-7"
            onClick={reset}
            disabled={saving}
          >
            Reset to defaults
          </Button>
        ) : null}
        <Button
          size="sm"
          className="h-7"
          onClick={save}
          disabled={!dirty || invalid || saving}
        >
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </div>
  );
}

/** The card as the detail page shows it: loading, a problem, or the form. */
export function ModelLaunchSettings({
  model,
  reloadsOnSave,
}: {
  model: LocalModel;
  reloadsOnSave: boolean;
}) {
  const settings = useSettings();
  if (settings.isPending) {
    return (
      <div
        aria-busy="true"
        className="flex flex-col gap-3 rounded-[10px] border p-4"
      >
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }
  if (settings.isError) {
    return (
      <p
        role="alert"
        className="rounded-[10px] border p-4 text-destructive text-sm"
      >
        Launch settings could not be read. {settings.error.message}
      </p>
    );
  }
  return (
    <LaunchSettings
      key={model.id}
      model={model}
      settings={settings.data}
      reloadsOnSave={reloadsOnSave}
    >
      <LaunchSettingsHeader />
      <LaunchSettingsFields />
      <LaunchSettingsFooter />
    </LaunchSettings>
  );
}
