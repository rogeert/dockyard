import type { ReactNode } from "react";

/** A titled card of flag rows. */
export function FlagGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="overflow-hidden rounded-[10px] border bg-background"
    >
      <h2 className="px-4 pt-3 pb-1 font-semibold text-muted-foreground text-xs">
        {title}
      </h2>
      <div className="divide-y">{children}</div>
    </section>
  );
}

/**
 * One flag: its name, the flag itself and a line about it on the left, and
 * the control (children) on the right. `problem` replaces the description.
 */
export function FlagRow({
  label,
  flag,
  description,
  problem,
  children,
}: {
  label: string;
  flag: string;
  description: string;
  problem?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="flex min-w-48 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline gap-2 font-medium text-sm">
          {label}
          <span className="font-mono font-normal text-[11px] text-muted-foreground">
            {flag}
          </span>
        </span>
        <span
          className={`text-xs ${problem ? "text-destructive" : "text-muted-foreground"}`}
          role={problem ? "alert" : undefined}
        >
          {problem ?? description}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}
