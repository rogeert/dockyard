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
                data-swatch={value}
                className="accent-swatch size-6 rounded-md"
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
