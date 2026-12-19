import { cn } from "cn";
import type { ReactNode } from "react";

/**
 * A flat list on the left and the picked item on the right, separated by one
 * hairline. It sits under the page's toolbar and fills the rest of the page.
 */
export function SplitView({ children }: { children: ReactNode }) {
  return <div className="flex min-h-0 min-w-0 flex-1">{children}</div>;
}

export function SplitViewList({
  label,
  className,
  children,
}: {
  label: string;
  /** Replaces the default 320 px width, for example `flex-1`. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className={cn(
        "flex min-w-0 shrink-0 flex-col overflow-hidden border-r bg-background",
        className ?? "w-80",
      )}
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
  /** Leave out when the page toolbar already carries the title. */
  title?: string;
  count?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 border-b px-4 py-3 empty:hidden">
      {title ? (
        <div className="flex items-baseline gap-2">
          <h2 className="font-semibold text-[13px]">{title}</h2>
          {count ? (
            <span className="text-muted-foreground text-xs">{count}</span>
          ) : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}

export function SplitViewListBody({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">{children}</div>
  );
}

/** The main area beside a list: flat, on the page background. */
export function SplitViewDetail({ children }: { children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-auto bg-background">
      {children}
    </section>
  );
}

/** The inspector: a fixed-width column on the tinted surface. */
export function SplitViewInspector({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={label}
      className="flex w-[400px] shrink-0 flex-col overflow-auto border-l bg-pane"
    >
      {children}
    </aside>
  );
}

/**
 * An empty or error state that takes the place of a whole split view (or of
 * the detail area), centred.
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
    <section className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center overflow-auto bg-background px-7 py-6 text-center">
      <div className="flex max-w-[440px] flex-col items-center gap-3">
        {icon ? (
          <span
            aria-hidden="true"
            className="flex size-12 items-center justify-center rounded-lg border bg-pane text-muted-foreground [&_svg]:size-6"
          >
            {icon}
          </span>
        ) : null}
        <h2 className="font-semibold text-[15px]">{title}</h2>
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
