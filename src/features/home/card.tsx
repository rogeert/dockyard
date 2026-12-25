import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A bordered card with a label for assistive technology. */
export function Card({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className={cn(
        "min-w-0 shrink-0 overflow-hidden rounded-xl border bg-card",
        className,
      )}
    >
      {children}
    </section>
  );
}

/** Title, a muted note and optional actions on the right. */
export function CardHead({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-7 items-center gap-2">
      <h2 className="shrink-0 font-semibold text-sm">{title}</h2>
      {note ? (
        <span className="min-w-0 truncate text-[13px] text-muted-foreground tabular-nums">
          {note}
        </span>
      ) : null}
      <span className="flex-1" />
      {children}
    </div>
  );
}
