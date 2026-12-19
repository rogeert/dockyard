import type { ReactNode } from "react";

/** A bordered card with a label for assistive technology. */
export function Card({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className="min-w-0 overflow-hidden rounded-[10px] border bg-background"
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
    <div className="flex min-h-[50px] items-center gap-2 px-3.5 py-2.5">
      <h2 className="font-semibold text-sm">{title}</h2>
      {note ? (
        <span className="text-muted-foreground text-xs">{note}</span>
      ) : null}
      <span className="flex-1" />
      {children}
    </div>
  );
}
