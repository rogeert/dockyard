/** One option of a segmented flag control; a null value opens a number field. */
export type FlagChoice = { label: string; value: string | null };

export const CUSTOM = "Custom";

export const CONTEXT_CHOICES: readonly FlagChoice[] = [
  { label: "Model", value: "" },
  { label: "8K", value: "8192" },
  { label: "16K", value: "16384" },
  { label: "32K", value: "32768" },
  { label: CUSTOM, value: null },
];

export const GPU_LAYER_CHOICES: readonly FlagChoice[] = [
  { label: "Auto", value: "auto" },
  { label: "All", value: "all" },
  { label: CUSTOM, value: null },
];

export const PARALLEL_CHOICES: readonly FlagChoice[] = [
  { label: "Auto", value: "" },
  { label: "1", value: "1" },
  { label: "2", value: "2" },
  { label: "4", value: "4" },
  { label: CUSTOM, value: null },
];

export const THREAD_CHOICES: readonly FlagChoice[] = [
  { label: "Auto", value: "" },
  { label: CUSTOM, value: null },
];

/**
 * Which option is selected for the text in the field. Custom stays selected
 * while the person is typing a value, even one that equals a preset.
 */
export function selectedChoice(
  choices: readonly FlagChoice[],
  text: string,
  customOpen: boolean,
): string {
  if (customOpen) return CUSTOM;
  const wanted = text.trim().toLowerCase();
  const match = choices.find((choice) => choice.value === wanted);
  return match ? match.label : CUSTOM;
}

/** The text a click on an option sets, or null for Custom (keep the text). */
export function choiceText(
  choices: readonly FlagChoice[],
  label: string,
): string | null {
  return choices.find((choice) => choice.label === label)?.value ?? null;
}

/** What to put in the number field when Custom is chosen: nothing that is a preset. */
export function customStart(
  choices: readonly FlagChoice[],
  text: string,
): string {
  const wanted = text.trim().toLowerCase();
  return choices.some((choice) => choice.value === wanted) ? "" : text;
}
