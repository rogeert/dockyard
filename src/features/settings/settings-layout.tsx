import type { ReactNode } from "react";
import { SplitViewDetail } from "@/components/split-view";

/** One subpage: its title over its blocks, in the main area. */
export function SettingsPage({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <SplitViewDetail>
      <div className="flex max-w-[760px] flex-col gap-5 px-10 py-6">
        <header>
          <h2 className="font-bold text-xl">{title}</h2>
          {description ? (
            <p className="mt-0.5 text-muted-foreground">{description}</p>
          ) : null}
        </header>
        {children}
      </div>
    </SplitViewDetail>
  );
}

/** A hairline block of related settings. */
export function SettingsCard({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3.5 rounded-xl border bg-card p-4"
    >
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
      className={`flex items-center gap-3 ${divided ? "border-t pt-3" : ""}`}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-medium">{label}</span>
        {description ? (
          <span className="text-muted-foreground text-xs">{description}</span>
        ) : null}
      </div>
      {children}
    </div>
  );
}
