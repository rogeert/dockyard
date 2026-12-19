import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** One block of the Server page: no frame, the heading and spacing group it. */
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
      className={cn("flex min-w-0 flex-col gap-2.5", className)}
    >
      {children}
    </section>
  );
}

/** The block's title with a quiet note beside it. */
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
    <div className="flex min-h-7 items-baseline gap-2">
      <h2 className="font-semibold text-[15px]">{children}</h2>
      {note ? (
        <span className="truncate text-muted-foreground text-xs">{note}</span>
      ) : null}
      <span className="flex-1" />
      {aside ? <span className="flex items-center gap-2">{aside}</span> : null}
    </div>
  );
}

/** Free content inside a block. */
export function SectionBody({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("flex flex-col gap-2", className)}>{children}</div>;
}

/** A label on the left, the control on the right, the hint beneath. */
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
    <div className="flex flex-col gap-1">
      <div className="flex min-h-7 items-center justify-between gap-3">
        <label htmlFor={htmlFor} className="text-[12.5px]">
          {label}
        </label>
        <div className="flex flex-col items-end gap-1">{children}</div>
      </div>
      {hint ? (
        <p className="text-muted-foreground text-xs leading-relaxed">{hint}</p>
      ) : null}
    </div>
  );
}

/** A small label above its control. */
export function SettingField({
  label,
  htmlFor,
  children,
  className,
}: {
  label: ReactNode;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label
        htmlFor={htmlFor}
        className="font-semibold text-[11.5px] text-muted-foreground"
      >
        {label}
      </label>
      {children}
    </div>
  );
}
