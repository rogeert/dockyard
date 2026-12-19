import type { ReactNode } from "react";

/**
 * A list on the left and the details of the picked item on the right, as two
 * floating panels.
 */
export function SplitView({ children }: { children: ReactNode }) {
  return <div className="flex min-h-0 min-w-0 flex-1 gap-2">{children}</div>;
}

export function SplitViewList({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className="flex w-80 shrink-0 flex-col overflow-hidden rounded-[14px] bg-background"
    >
      {children}
    </section>
  );
}

export function SplitViewListHeader({
  title,
  count,
  children,
}: {
  title: string;
  count?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2.5 border-b px-4 pt-[18px] pb-3">
      <div className="flex items-baseline gap-2">
        <h1 className="font-extrabold text-[21px] tracking-tight">{title}</h1>
        {count ? <span className="text-muted-foreground">{count}</span> : null}
      </div>
      {children}
    </div>
  );
}

export function SplitViewListBody({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">{children}</div>
  );
}

export function SplitViewDetail({ children }: { children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-auto rounded-[14px] bg-background">
      {children}
    </section>
  );
}

/**
 * An empty or error state that takes the place of a whole split view (or of
 * the detail panel), centred in its own floating panel.
 */
export function SplitViewCentered({
  icon,
  title,
  description,
  children,
}: {
  icon?: ReactNode;
  title: string;
  description: ReactNode;
  /** Buttons, quiet one first and the main action last. */
  children?: ReactNode;
}) {
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center overflow-auto rounded-[14px] bg-background px-7 py-6 text-center">
      <div className="flex max-w-[440px] flex-col items-center gap-3">
        {icon ? (
          <span
            aria-hidden="true"
            className="flex size-14 items-center justify-center rounded-full bg-pane text-muted-foreground [&_svg]:size-7"
          >
            {icon}
          </span>
        ) : null}
        <h2 className="font-extrabold text-[21px] tracking-tight">{title}</h2>
        <p className="text-muted-foreground leading-relaxed">{description}</p>
        {children ? (
          <div className="mt-1.5 flex flex-wrap justify-center gap-2">
            {children}
          </div>
        ) : null}
      </div>
    </section>
  );
}
