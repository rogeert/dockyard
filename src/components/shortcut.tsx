import { cn } from "cn";
import { formatShortcut } from "@/domain/shortcuts";
import { isMac } from "@/lib/platform";

/**
 * A key chip showing an action's shortcut, as Cmd on macOS and Ctrl
 * elsewhere. Decorative for screen readers: the action's own label or
 * aria-keyshortcuts carries the meaning.
 */
export function Shortcut({
  keys,
  className,
}: {
  keys: readonly string[];
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex h-[18px] shrink-0 items-center whitespace-nowrap rounded-[4px] border border-line-strong border-b-2 bg-background px-[5px] font-medium font-mono text-[10.5px] text-muted-foreground leading-none",
        className,
      )}
    >
      {formatShortcut(keys, isMac)}
    </span>
  );
}
