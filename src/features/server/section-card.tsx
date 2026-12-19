import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A hairline-bordered block on a Server tab; the label names it for screen readers. */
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
        "flex flex-col overflow-hidden rounded-lg border bg-background",
        className,
      )}
    >
      {children}
    </section>
  );
}

/** The block's title row with a quiet note beside it, closed by a hairline. */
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
    <div className="flex min-h-10 items-center gap-2.5 border-b px-4 py-2">
      <h2 className="font-semibold text-[12.5px]">{children}</h2>
      {note ? (
        <span className="text-muted-foreground text-xs">{note}</span>
      ) : null}
      <span className="flex-1" />
      {aside}
    </div>
  );
}

/** Free content inside a block, padded to line up with the rows. */
export function SectionBody({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-3 px-4 py-3.5", className)}>
      {children}
    </div>
  );
}

/** A label on the left with its hint beneath, the control on the right. */
export function SettingRow({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-6 border-b px-4 py-3 last:border-b-0">
      <div className="flex w-56 shrink-0 flex-col gap-0.5">
        <label htmlFor={htmlFor} className="font-medium text-[13px]">
          {label}
        </label>
        {hint ? (
          <span className="text-muted-foreground text-xs leading-relaxed">
            {hint}
          </span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
        {children}
      </div>
    </div>
  );
}
