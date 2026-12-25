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
        "flex flex-col gap-3 rounded-xl border bg-card p-4",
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
    <div className="flex items-baseline gap-2">
      <h2 className="font-semibold text-sm">{children}</h2>
      {note ? (
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {note}
        </span>
      ) : null}
      <span className="flex-1" />
      {aside}
    </div>
  );
}

/** One setting: what it is on the left, its control on the right. */
export function SettingRow({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3">
      <div className="flex min-w-0 flex-1 basis-56 flex-col">
        <span className="font-medium">{title}</span>
        {description ? (
          <span className="text-[13px] text-muted-foreground">
            {description}
          </span>
        ) : null}
      </div>
      {children ? (
        <div className="flex shrink-0 items-center gap-2">{children}</div>
      ) : null}
    </div>
  );
}
