import { FIT_LABELS, type Fit } from "@/domain/discover";
import { cn } from "@/lib/utils";

const TONE: Record<Fit, string> = {
  gpu: "bg-success-soft text-success",
  split: "bg-warning-soft text-warning",
  ram: "bg-warning-soft text-warning",
  none: "bg-destructive-soft text-destructive",
};

/** "Fits GPU", "GPU + RAM" or "Too large", as a tinted pill. */
export function FitPill({ fit, className }: { fit: Fit; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center justify-center whitespace-nowrap rounded-full px-2 font-medium text-[11.5px]",
        TONE[fit],
        className,
      )}
    >
      {FIT_LABELS[fit]}
    </span>
  );
}
