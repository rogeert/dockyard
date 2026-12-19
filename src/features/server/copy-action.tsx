import { CheckIcon, CopyIcon, XIcon } from "lucide-react";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

type CopyState = "idle" | "copied" | "failed";

/**
 * A button that copies text built at the moment of the click, so a large
 * log is not joined on every render. It says "Copied" for a moment.
 */
export function CopyAction({
  getText,
  label,
  children,
  iconOnly = false,
  variant = "outline",
  size = "sm",
  className,
}: {
  getText: () => string;
  /** The accessible name when the visible one is only an icon. */
  label?: string;
  children?: string;
  iconOnly?: boolean;
  variant?: ComponentProps<typeof Button>["variant"];
  size?: ComponentProps<typeof Button>["size"];
  className?: string;
}) {
  const [state, setState] = useState<CopyState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const copy = async () => {
    let next: CopyState = "copied";
    try {
      await navigator.clipboard.writeText(getText());
    } catch {
      // The webview can refuse clipboard access, for example without focus.
      next = "failed";
    }
    setState(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 1500);
  };

  const Icon =
    state === "copied" ? CheckIcon : state === "failed" ? XIcon : CopyIcon;
  const text =
    state === "copied"
      ? "Copied"
      : state === "failed"
        ? "Copy failed"
        : (children ?? "Copy");
  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      aria-label={iconOnly ? (label ?? text) : undefined}
      title={iconOnly ? (label ?? text) : undefined}
      onClick={copy}
    >
      <Icon />
      {iconOnly ? (
        <span className="sr-only" aria-live="polite">
          {state === "idle" ? "" : text}
        </span>
      ) : (
        <span aria-live="polite">{text}</span>
      )}
    </Button>
  );
}
