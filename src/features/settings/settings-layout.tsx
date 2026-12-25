import type { ReactNode } from "react";
import { SplitViewDetail } from "@/components/split-view";

/** One subpage: its title over its cards, in the detail panel. */
export function SettingsPage({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <SplitViewDetail>
      <div className="flex max-w-3xl flex-col gap-4 p-6">
        <h1 className="font-semibold text-2xl leading-8">{title}</h1>
        {children}
      </div>
    </SplitViewDetail>
  );
}

export function SettingsCard({
  title,
  hideTitle = false,
  children,
}: {
  title: string;
  /** For the only card on a page, where the page's title says the same. */
  hideTitle?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-xl border bg-card p-4"
    >
      {hideTitle ? null : <h2 className="font-semibold text-sm">{title}</h2>}
      {children}
    </section>
  );
}

/** A label with its description on the left and the control on the right. */
export function SettingsRow({
  label,
  description,
  children,
  divided = false,
}: {
  label: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** Draws a line above, to separate rows inside one card. */
  divided?: boolean;
}) {
  return (
    <div
      className={`flex items-center gap-6 ${divided ? "border-t pt-3" : ""}`}
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{label}</span>
        {description ? (
          <span className="text-[13px] text-muted-foreground">
            {description}
          </span>
        ) : null}
      </div>
      {children}
    </div>
  );
}
