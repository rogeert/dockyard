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
import { cn } from "@/lib/utils";
import { useAppearance } from "@/state/appearance";
import { SettingsCard, SettingsRow } from "./settings-layout";

const MODE_NAMES: Record<Mode, string> = {
  light: "Light",
  dark: "Dark",
  system: "System",
};

export function SettingsAppearance() {
  const mode = useAppearance((s) => s.mode);
  const palette = useAppearance((s) => s.palette);
  const accent = useAppearance((s) => s.accent);
  const setMode = useAppearance((s) => s.setMode);
  const setPalette = useAppearance((s) => s.setPalette);
  const setAccent = useAppearance((s) => s.setAccent);

  return (
    <SettingsCard title="Appearance" hideTitle>
      <SettingsRow
        label="Mode"
        description="System follows your computer's setting"
      >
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
            <ToggleGroupItem key={value} value={value}>
              {MODE_NAMES[value]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </SettingsRow>

      <SettingsRow
        divided
        label={<span id="theme-label">Theme</span>}
        description="The tint of the greys"
      >
        <RadioGroup
          aria-labelledby="theme-label"
          value={palette}
          onValueChange={(value) => {
            if (isPalette(value)) setPalette(value);
          }}
          className="flex w-auto gap-2"
        >
          {PALETTES.map((value) => (
            <SwatchOption
              key={value}
              value={value}
              label={PALETTE_LABELS[value]}
              className="palette-swatch"
            />
          ))}
        </RadioGroup>
      </SettingsRow>

      <SettingsRow
        divided
        label={<span id="accent-label">Accent</span>}
        description="Used for the main action and what is in progress"
      >
        <RadioGroup
          aria-labelledby="accent-label"
          value={accent}
          onValueChange={(value) => {
            if (isAccent(value)) setAccent(value);
          }}
          className="flex w-auto gap-2"
        >
          {ACCENTS.map((value) => (
            <SwatchOption
              key={value}
              value={value}
              label={ACCENT_LABELS[value]}
              className="accent-swatch"
            />
          ))}
        </RadioGroup>
      </SettingsRow>
    </SettingsCard>
  );
}

/** A colour and its name as one choice in a radio group. */
function SwatchOption({
  value,
  label,
  className,
}: {
  value: string;
  label: string;
  className: string;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the radio inside is the control.
    <label className="relative flex h-8 cursor-pointer items-center gap-2 rounded-md border px-2 text-[13px] transition-colors hover:bg-accent has-data-checked:border-line-strong has-data-checked:bg-accent has-focus-visible:ring-2 has-focus-visible:ring-ring">
      <RadioGroupItem
        value={value}
        className="absolute inset-0 size-full opacity-0"
      />
      <span
        aria-hidden="true"
        data-swatch={value}
        className={cn("size-3.5 rounded-xs border", className)}
      />
      {label}
    </label>
  );
}
