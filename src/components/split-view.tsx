import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A list on the left and the details of the picked item on the right, as two
 * floating panels.
 */
export function SplitView({ children }: { children: ReactNode }) {
  return <div className="flex min-h-0 min-w-0 flex-1 gap-2">{children}</div>;
}

export function SplitViewList({
  label,
  narrow = false,
  children,
}: {
  label: string;
  /** For a short list of names, such as the Settings pages. */
  narrow?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className={cn(
        "flex shrink-0 flex-col overflow-hidden rounded-2xl border bg-background",
        narrow ? "w-52 narrow:w-40" : "w-80 narrow:w-64",
      )}
    >
      {children}
    </section>
  );
}

export function SplitViewListHeader({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count?: ReactNode;
  /** A control on the title's line. */
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 px-4 pt-5 pb-3">
      <div className="flex min-h-8 items-center gap-2 narrow:flex-wrap">
        <h1 className="font-semibold text-2xl leading-8">{title}</h1>
        {count ? (
          <span className="text-[13px] text-muted-foreground tabular-nums">
            {count}
          </span>
        ) : null}
        <span className="flex-1" />
        {action}
      </div>
      {children}
    </div>
  );
}

export function SplitViewListBody({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto px-2">
      {children}
    </div>
  );
}

export function SplitViewDetail({ children }: { children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-auto rounded-2xl border bg-background">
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
    <section className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center overflow-auto rounded-2xl border bg-background p-6 text-center">
      <div className="flex max-w-[440px] flex-col items-center gap-2">
        {icon ? (
          <span
            aria-hidden="true"
            className="text-muted-foreground [&_svg]:size-6"
          >
            {icon}
          </span>
        ) : null}
        <h2 className="font-semibold text-base">{title}</h2>
        <p className="text-muted-foreground">{description}</p>
        {children ? (
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            {children}
          </div>
        ) : null}
      </div>
    </section>
  );
}
