import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A bordered group on a Server tab; the heading names it for screen readers. */
export function SectionCard({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={label}
      className={cn(
        "flex flex-col gap-3 rounded-[10px] border bg-background p-3.5",
        className,
      )}
    >
      {children}
    </section>
  );
}

/** The card's title with a quiet note beside it. */
export function SectionHeading({
  children,
  note,
  aside,
}: {
  children: ReactNode;
  note?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="flex items-baseline gap-2.5">
      <h2 className="font-semibold text-sm">{children}</h2>
      {note ? (
        <span className="text-muted-foreground text-xs">{note}</span>
      ) : null}
      <span className="flex-1" />
      {aside}
    </div>
  );
}
