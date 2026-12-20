import { gpuLayersProblem, type ModelPreset } from "./settings";

/** Limits match `validate` in `src-tauri/src/server/presets.rs`. */
export const MAX_PRESET_CONTEXT = 16_777_216;
export const MAX_PRESET_TOP_K = 1_000_000;

export const PRESET_FIELDS = [
  "contextSize",
  "gpuLayers",
  "temperature",
  "topP",
  "topK",
  "minP",
] as const;
export type PresetField = (typeof PRESET_FIELDS)[number];

/** What the person has typed. A blank field uses the server's value. */
export type PresetDraft = Record<PresetField, string>;

export const EMPTY_DRAFT: PresetDraft = {
  contextSize: "",
  gpuLayers: "",
  temperature: "",
  topP: "",
  topK: "",
  minP: "",
};

/** What llama-server uses when nothing else says otherwise. */
export const SAMPLING_DEFAULTS = {
  temperature: "0.8",
  topP: "0.95",
  topK: "40",
  minP: "0.05",
} as const;

export function presetToDraft(preset: ModelPreset): PresetDraft {
  return {
    contextSize: preset.contextSize?.toString() ?? "",
    gpuLayers: preset.gpuLayers ?? "",
    temperature: preset.temperature?.toString() ?? "",
    topP: preset.topP?.toString() ?? "",
    topK: preset.topK?.toString() ?? "",
    minP: preset.minP?.toString() ?? "",
  };
}

function rangeProblem(input: string, min: number, max: number): string | null {
  if (!/^\d+(\.\d+)?$/.test(input)) return "Enter a number.";
  const value = Number(input);
  if (value < min || value > max) return `Use ${min} to ${max}.`;
  return null;
}

function wholeProblem(input: string, min: number, max: number): string | null {
  if (!/^\d+$/.test(input)) return "Enter a whole number.";
  const value = Number(input);
  if (value < min || value > max) {
    return `Use ${min.toLocaleString("en")} to ${max.toLocaleString("en")}.`;
  }
  return null;
}

/** The first problem with each filled-in field; blank fields are fine. */
export function draftProblems(
  draft: PresetDraft,
): Partial<Record<PresetField, string>> {
  const out: Partial<Record<PresetField, string>> = {};
  const check = (
    field: PresetField,
    test: (input: string) => string | null,
  ) => {
    const input = draft[field].trim();
    if (input === "") return;
    const problem = test(input);
    if (problem) out[field] = problem;
  };
  check("contextSize", (v) => wholeProblem(v, 1, MAX_PRESET_CONTEXT));
  check("gpuLayers", gpuLayersProblem);
  check("temperature", (v) => rangeProblem(v, 0, 2));
  check("topP", (v) => rangeProblem(v, 0, 1));
  check("topK", (v) => wholeProblem(v, 0, MAX_PRESET_TOP_K));
  check("minP", (v) => rangeProblem(v, 0, 1));
  return out;
}

/** The preset a valid draft stands for. Blank fields stay unset. */
export function draftToPreset(draft: PresetDraft): ModelPreset {
  const preset: ModelPreset = {};
  const text = (field: PresetField) => draft[field].trim();
  if (text("contextSize")) preset.contextSize = Number(text("contextSize"));
  if (text("gpuLayers")) preset.gpuLayers = text("gpuLayers").toLowerCase();
  if (text("temperature")) preset.temperature = Number(text("temperature"));
  if (text("topP")) preset.topP = Number(text("topP"));
  if (text("topK")) preset.topK = Number(text("topK"));
  if (text("minP")) preset.minP = Number(text("minP"));
  return preset;
}

/** Whether two presets hold the same values, whatever order they were built in. */
export function samePreset(a: ModelPreset, b: ModelPreset): boolean {
  return PRESET_FIELDS.every((field) => a[field] === b[field]);
}
