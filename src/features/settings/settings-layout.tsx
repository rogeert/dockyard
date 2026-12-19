import type { ReactNode } from "react";

/** A settings page: a title over groups of label-and-control rows. */
export function SettingsPage({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 flex-1 overflow-auto rounded-[14px] bg-background px-7 py-6">
      <div className="flex max-w-3xl flex-col gap-8">
        <h1 className="font-bold text-[28px] tracking-tight">{title}</h1>
        {children}
      </div>
    </div>
  );
}

export function SettingsGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-5">
      <h2 className="font-semibold text-base">{title}</h2>
      <div className="grid grid-cols-[180px_minmax(0,1fr)] items-start gap-x-6 gap-y-5">
        {children}
      </div>
    </section>
  );
}

/** One row: the label column, then the control with an optional hint. */
export function SettingsRow({
  label,
  htmlFor,
  hint,
  hintId,
  hintTone = "muted",
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  hintId?: string;
  hintTone?: "muted" | "error";
  children: ReactNode;
}) {
  return (
    <>
      {htmlFor ? (
        <label htmlFor={htmlFor} className="pt-2 font-medium text-sm">
          {label}
        </label>
      ) : (
        <span className="pt-2 font-medium text-sm">{label}</span>
      )}
      <div className="flex min-w-0 flex-col gap-2">
        {children}
        {hint ? (
          <p
            id={hintId}
            className={
              hintTone === "error"
                ? "text-destructive text-xs"
                : "text-muted-foreground text-xs"
            }
          >
            {hint}
          </p>
        ) : null}
      </div>
    </>
  );
}
