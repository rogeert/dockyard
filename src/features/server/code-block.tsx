import { cn } from "@/lib/utils";

/** Code on the recessed surface. It scrolls sideways and takes focus to do so. */
export function CodeBlock({
  children,
  label,
  className,
}: {
  children: string;
  label: string;
  className?: string;
}) {
  return (
    <section aria-label={label}>
      <pre
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus so it can be scrolled from the keyboard.
        tabIndex={0}
        className={cn(
          "overflow-x-auto rounded-lg bg-chrome p-3 font-mono text-foreground text-xs leading-relaxed outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
          className,
        )}
      >
        {children}
      </pre>
    </section>
  );
}
