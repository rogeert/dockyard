import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export type SegmentedOption = {
  value: string;
  title: string;
  description: React.ReactNode;
};

/**
 * One choice out of a few, as a segmented control with the chosen option's
 * description beneath it. Pressing the chosen segment again keeps it chosen.
 */
export function SegmentedChoice({
  label,
  value,
  options,
  onValueChange,
  disabled,
}: {
  label: string;
  value: string;
  options: SegmentedOption[];
  onValueChange: (value: string) => void;
  disabled?: boolean;
}) {
  const chosen = options.find((option) => option.value === value);
  return (
    <div className="flex flex-col items-start gap-1.5">
      <ToggleGroup
        aria-label={label}
        spacing={0}
        value={[value]}
        disabled={disabled}
        className="rounded-md bg-rail p-0.5"
        onValueChange={(values) => {
          const next = values[0];
          if (typeof next === "string") onValueChange(next);
        }}
      >
        {options.map((option) => (
          <ToggleGroupItem
            key={option.value}
            value={option.value}
            className="h-6 rounded-[4px] px-3 font-medium text-[12.5px] text-foreground-2 aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-none"
          >
            {option.title}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {chosen ? (
        <p className="text-muted-foreground text-xs leading-relaxed">
          {chosen.description}
        </p>
      ) : null}
    </div>
  );
}
