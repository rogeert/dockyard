import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  ACCENT_LABELS,
  ACCENTS,
  isAccent,
  isMode,
  MODE_LABELS,
  MODES,
} from "@/domain/appearance";
import { useAppearance } from "@/state/appearance";
import { SettingsGroup, SettingsRow } from "./settings-layout";

// Swatches show each accent as it looks in both modes, so the choice does not
// depend on the mode shown right now.
const SWATCH: Record<(typeof ACCENTS)[number], string> = {
  cobalt: "linear-gradient(135deg, #2f5bd3 50%, #7aa2ff 50%)",
  moss: "linear-gradient(135deg, #4d7a1f 50%, #a3c86b 50%)",
  signal: "linear-gradient(135deg, #8a6d00 50%, #f4d35e 50%)",
  rose: "linear-gradient(135deg, #b0306a 50%, #f49ac1 50%)",
};

export function SettingsAppearance() {
  const mode = useAppearance((s) => s.mode);
  const accent = useAppearance((s) => s.accent);
  const setMode = useAppearance((s) => s.setMode);
  const setAccent = useAppearance((s) => s.setAccent);

  return (
    <SettingsGroup title="Appearance">
      <SettingsRow label="Mode" hint="Applies straight away.">
        <ToggleGroup
          aria-label="Mode"
          variant="outline"
          spacing={0}
          value={[mode]}
          onValueChange={(values) => {
            const next = values[0];
            if (isMode(next)) setMode(next);
          }}
        >
          {MODES.map((value) => (
            <ToggleGroupItem
              key={value}
              value={value}
              className="px-4 aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
            >
              {MODE_LABELS[value]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </SettingsRow>
      <SettingsRow label="Accent">
        <RadioGroup
          aria-label="Accent"
          value={accent}
          onValueChange={(value) => {
            if (isAccent(value)) setAccent(value);
          }}
          className="grid-cols-2 gap-2"
        >
          {ACCENTS.map((value) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: the radio inside is the control.
            <label
              key={value}
              className="flex cursor-pointer items-center gap-3 rounded-md border p-2.5 has-data-checked:border-primary has-data-checked:bg-accent-soft"
            >
              <RadioGroupItem value={value} />
              <span
                aria-hidden="true"
                className="size-6 rounded-md"
                style={{ background: SWATCH[value] }}
              />
              <span className="font-medium text-sm">
                {ACCENT_LABELS[value]}
              </span>
            </label>
          ))}
        </RadioGroup>
      </SettingsRow>
    </SettingsGroup>
  );
}
