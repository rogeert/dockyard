import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  ACCENT_LABELS,
  ACCENTS,
  isAccent,
  isMode,
  isPalette,
  MODES,
  type Mode,
  PALETTE_LABELS,
  PALETTES,
} from "@/domain/appearance";
import { useAppearance } from "@/state/appearance";
import { SettingsCard } from "./settings-layout";

const MODE_NAMES: Record<Mode, string> = {
  light: "Light",
  dark: "Dark",
  system: "System",
};

const LABEL_WIDTH = "w-[70px] shrink-0 font-medium";

export function SettingsAppearance() {
  const mode = useAppearance((s) => s.mode);
  const palette = useAppearance((s) => s.palette);
  const accent = useAppearance((s) => s.accent);
  const setMode = useAppearance((s) => s.setMode);
  const setPalette = useAppearance((s) => s.setPalette);
  const setAccent = useAppearance((s) => s.setAccent);

  return (
    <SettingsCard title="Appearance">
      <div className="flex items-center gap-3">
        <span className={LABEL_WIDTH}>Mode</span>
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
              className="h-8 px-3.5 aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
            >
              {MODE_NAMES[value]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <div className="flex gap-3">
        <span id="theme-label" className={`${LABEL_WIDTH} pt-1.5`}>
          Theme
        </span>
        <RadioGroup
          aria-labelledby="theme-label"
          value={palette}
          onValueChange={(value) => {
            if (isPalette(value)) setPalette(value);
          }}
          className="grid-cols-3 gap-2"
        >
          {PALETTES.map((value) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: the radio inside is the control.
            <label
              key={value}
              className="flex cursor-pointer flex-col gap-2 rounded-lg border p-2 has-focus-visible:ring-2 has-focus-visible:ring-ring has-data-checked:border-primary has-data-checked:bg-accent-soft"
            >
              <span
                aria-hidden="true"
                data-swatch={value}
                className="palette-swatch h-[38px] rounded-[5px] border"
              />
              <span className="flex items-center gap-2">
                <RadioGroupItem value={value} />
                <span className="font-semibold text-[13px]">
                  {PALETTE_LABELS[value]}
                </span>
              </span>
            </label>
          ))}
        </RadioGroup>
      </div>

      <div className="flex items-center gap-3">
        <span id="accent-label" className={LABEL_WIDTH}>
          Accent
        </span>
        <RadioGroup
          aria-labelledby="accent-label"
          value={accent}
          onValueChange={(value) => {
            if (isAccent(value)) setAccent(value);
          }}
          className="flex w-auto gap-2"
        >
          {ACCENTS.map((value) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: the radio inside is the control.
            <label
              key={value}
              title={ACCENT_LABELS[value]}
              className="relative flex size-8 cursor-pointer items-center justify-center rounded-full border-2 border-transparent has-focus-visible:ring-2 has-focus-visible:ring-ring has-data-checked:border-primary"
            >
              <RadioGroupItem
                value={value}
                aria-label={ACCENT_LABELS[value]}
                className="absolute inset-0 size-full border-0 bg-transparent opacity-0 data-checked:bg-transparent"
              />
              <span
                aria-hidden="true"
                data-swatch={value}
                className="accent-swatch size-5 rounded-full"
              />
            </label>
          ))}
        </RadioGroup>
        <span className="text-muted-foreground">{ACCENT_LABELS[accent]}</span>
      </div>
    </SettingsCard>
  );
}
