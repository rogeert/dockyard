import type { ReactNode } from "react";
import { SplitViewDetail } from "@/components/split-view";
import { Card } from "@/components/ui/card";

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
      <div className="flex max-w-2xl flex-col gap-4 px-7 py-6">
        <h1 className="font-extrabold text-[30px] tracking-tight">{title}</h1>
        {children}
      </div>
    </SplitViewDetail>
  );
}

export function SettingsCard({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <Card
      role="region"
      aria-label={title}
      className="gap-3.5 rounded-[10px] bg-background p-4 ring-0 outline outline-1 -outline-offset-1 outline-border"
    >
      <h2 className="font-bold text-sm">{title}</h2>
      {children}
    </Card>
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
