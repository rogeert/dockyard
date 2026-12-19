import { CircleCheckIcon, CircleDotIcon, CircleIcon } from "lucide-react";
import { FIT_LABELS, type Fit } from "@/domain/discover";
import { cn } from "@/lib/utils";

const TONE: Record<Fit, string> = {
  gpu: "text-success",
  split: "text-warning",
  ram: "text-warning",
  none: "text-muted-foreground",
};

const ICON = {
  gpu: CircleCheckIcon,
  split: CircleDotIcon,
  ram: CircleDotIcon,
  none: CircleIcon,
} satisfies Record<Fit, unknown>;

/** The verdict as a small icon; the words are there for screen readers. */
export function FitIcon({ fit, className }: { fit: Fit; className?: string }) {
  const Icon = ICON[fit];
  return (
    <span className={cn("inline-flex shrink-0", TONE[fit], className)}>
      <Icon className="size-[13px]" aria-hidden="true" />
      <span className="sr-only">{FIT_LABELS[fit]}</span>
    </span>
  );
}

/** "Fits GPU", "GPU + RAM" or "Too large", with its icon. */
export function FitPill({ fit, className }: { fit: Fit; className?: string }) {
  const Icon = ICON[fit];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap font-medium text-xs",
        fit === "none" ? "text-foreground-2" : TONE[fit],
        className,
      )}
    >
      <Icon className={cn("size-[13px]", TONE[fit])} aria-hidden="true" />
      {FIT_LABELS[fit]}
    </span>
  );
}
