import type { CSSProperties } from "react";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  ACCENT_LABELS,
  ACCENTS,
  isAccent,
  isMode,
  MODES,
  type Mode,
} from "@/domain/appearance";
import { useAppearance } from "@/state/appearance";
import { SettingsCard } from "./settings-layout";

export const MODE_NAMES: Record<Mode, string> = {
  light: "Light",
  dark: "Dark",
  system: "System",
};

/**
 * The previews always show their own theme, whichever one the app is in, so
 * they carry their own colours instead of reading the live tokens.
 */
const PREVIEW = {
  light: { bg: "#ffffff", side: "#f5f5f6", line: "#e4e4e7", ink: "#a1a1aa" },
  dark: { bg: "#17171a", side: "#1f1f23", line: "#2e2e34", ink: "#5a5a63" },
} as const;

function MiniWindow({ theme }: { theme: keyof typeof PREVIEW }) {
  const p = PREVIEW[theme];
  const line: CSSProperties = { background: p.ink };
  return (
    <span
      aria-hidden="true"
      className="flex h-full w-full overflow-hidden"
      style={{ background: p.bg }}
    >
      <span
        className="flex w-[28%] flex-col gap-1 border-r p-1.5"
        style={{ background: p.side, borderColor: p.line }}
      >
        <span className="h-1 w-full rounded-full bg-primary" />
        <span className="h-1 w-3/4 rounded-full" style={line} />
        <span className="h-1 w-2/3 rounded-full" style={line} />
      </span>
      <span className="flex flex-1 flex-col gap-1 p-1.5">
        <span className="h-1.5 w-1/2 rounded-full" style={line} />
        <span
          className="mt-0.5 h-5 rounded-[3px] border"
          style={{ borderColor: p.line }}
        />
        <span className="h-1 w-3/4 rounded-full" style={line} />
      </span>
    </span>
  );
}

/** System shows the light window on the left half and the dark on the right. */
function ThemePreview({ mode }: { mode: Mode }) {
  if (mode !== "system") return <MiniWindow theme={mode} />;
  return (
    <span aria-hidden="true" className="relative block h-full w-full">
      <span className="absolute inset-0">
        <MiniWindow theme="light" />
      </span>
      <span
        className="absolute inset-0"
        style={{ clipPath: "polygon(55% 0, 100% 0, 100% 100%, 35% 100%)" }}
      >
        <MiniWindow theme="dark" />
      </span>
    </span>
  );
}

export function SettingsAppearance() {
  const mode = useAppearance((s) => s.mode);
  const accent = useAppearance((s) => s.accent);
  const setMode = useAppearance((s) => s.setMode);
  const setAccent = useAppearance((s) => s.setAccent);

  return (
    <>
      <SettingsCard title="Theme">
        <h3 id="theme-label" className="font-medium">
          Theme
        </h3>
        <RadioGroup
          aria-labelledby="theme-label"
          value={mode}
          onValueChange={(value) => {
            if (isMode(value)) setMode(value);
          }}
          className="grid grid-cols-3 gap-3"
        >
          {MODES.map((value) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: the radio inside is the control.
            <label
              key={value}
              className="group relative flex cursor-pointer flex-col gap-2 rounded-lg border p-1.5 has-focus-visible:ring-2 has-focus-visible:ring-ring has-data-checked:border-primary has-data-checked:bg-accent-soft"
            >
              <RadioGroupItem
                value={value}
                aria-label={MODE_NAMES[value]}
                className="absolute inset-0 size-full border-0 bg-transparent opacity-0 data-checked:bg-transparent"
              />
              <span className="block h-[72px] overflow-hidden rounded-md border">
                <ThemePreview mode={value} />
              </span>
              <span className="px-1 pb-0.5 font-medium group-has-data-checked:text-accent-text">
                {MODE_NAMES[value]}
              </span>
            </label>
          ))}
        </RadioGroup>
      </SettingsCard>

      <SettingsCard title="Accent">
        <h3 id="accent-label" className="font-medium">
          Accent
        </h3>
        <RadioGroup
          aria-labelledby="accent-label"
          value={accent}
          onValueChange={(value) => {
            if (isAccent(value)) setAccent(value);
          }}
          className="grid grid-cols-4 gap-3"
        >
          {ACCENTS.map((value) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: the radio inside is the control.
            <label
              key={value}
              className="relative flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 has-focus-visible:ring-2 has-focus-visible:ring-ring has-data-checked:border-primary has-data-checked:bg-accent-soft"
            >
              <RadioGroupItem
                value={value}
                aria-label={ACCENT_LABELS[value]}
                className="absolute inset-0 size-full border-0 bg-transparent opacity-0 data-checked:bg-transparent"
              />
              <span
                aria-hidden="true"
                data-swatch={value}
                className="accent-swatch size-4 shrink-0 rounded-full"
              />
              <span className="font-medium">{ACCENT_LABELS[value]}</span>
            </label>
          ))}
        </RadioGroup>
      </SettingsCard>
    </>
  );
}
