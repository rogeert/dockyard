import { type ComponentProps, type ReactNode, useId } from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * A button that cannot be used yet but still takes focus, so keyboard and
 * screen-reader users learn why: the reason shows as a tooltip and is linked
 * to the button as its description. A truly disabled button would hide it.
 */
export function UnavailableAction({
  reason,
  size,
  className,
  children,
}: {
  reason: string;
  size?: ComponentProps<typeof Button>["size"];
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size={size}
            aria-disabled="true"
            aria-describedby={id}
            className={`cursor-not-allowed opacity-50 ${className ?? ""}`}
          />
        }
      >
        {children}
        <span id={id} className="sr-only">
          {reason}
        </span>
      </TooltipTrigger>
      <TooltipContent>{reason}</TooltipContent>
    </Tooltip>
  );
}
