import type { ReactNode } from "react";

/** A hairline-bordered block with a label for assistive technology. */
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
      className={`min-w-0 overflow-hidden rounded-lg border bg-background ${className ?? ""}`}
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
  note?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-10 items-center gap-2 border-b px-3.5">
      <h2 className="font-semibold text-[12.5px]">{title}</h2>
      {note ? (
        <span className="truncate text-muted-foreground text-xs">{note}</span>
      ) : null}
      <span className="flex-1" />
      {children}
    </div>
  );
}
