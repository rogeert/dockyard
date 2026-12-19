import type { ReactNode } from "react";

/** A list on the left and the details of the picked item on the right. */
export function SplitView({ children }: { children: ReactNode }) {
  return <div className="flex min-h-0 min-w-0 flex-1">{children}</div>;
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
      className="flex w-[330px] shrink-0 flex-col border-r bg-pane"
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
    <div className="flex flex-col gap-3 border-b px-4 pt-[18px] pb-3">
      <div className="flex items-baseline gap-2">
        <h1 className="font-bold text-[21px]">{title}</h1>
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
    <section className="flex min-w-0 flex-1 flex-col overflow-auto">
      {children}
    </section>
  );
}
