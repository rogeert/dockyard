import type { ReactNode } from "react";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

/** Two or more cards of which one is chosen; a radio group underneath. */
export function OptionCardGroup({
  label,
  value,
  onValueChange,
  disabled,
  children,
}: {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (typeof next === "string") onValueChange(next);
      }}
      className="grid-cols-1 gap-2.5 sm:grid-cols-2"
    >
      {children}
    </RadioGroup>
  );
}

export function OptionCard({
  value,
  title,
  description,
}: {
  value: string;
  title: string;
  description: ReactNode;
}) {
  return (
    // The radio inside is the label's control; Biome cannot see through the component.
    // biome-ignore lint/a11y/noLabelWithoutControl: see above
    <label className="flex cursor-pointer items-start gap-3 rounded-[10px] border p-3 text-sm transition-colors hover:bg-pane has-data-checked:border-primary has-data-checked:bg-accent-soft has-[[data-disabled]]:cursor-not-allowed has-[[data-disabled]]:opacity-60 has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
      <RadioGroupItem value={value} className="mt-0.5" />
      <span className="flex flex-col gap-0.5">
        <span className="font-semibold">{title}</span>
        <span className="text-muted-foreground text-xs leading-relaxed">
          {description}
        </span>
      </span>
    </label>
  );
}
