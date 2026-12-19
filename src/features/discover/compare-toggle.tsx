import { Checkbox } from "@/components/ui/checkbox";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { MAX_COMPARE } from "@/domain/compare";
import { cn } from "@/lib/utils";
import { useCompare } from "./compare-store";

/** The "Compare" checkbox; a fourth model is blocked with a reason. */
export function CompareToggle({
  repo,
  name,
  className,
  tabIndex,
}: {
  repo: string;
  name: string;
  className?: string;
  tabIndex?: number;
}) {
  const ticked = useCompare((s) => s.entries.some((e) => e.repo === repo));
  const full = useCompare((s) => s.entries.length >= MAX_COMPARE);
  const toggle = useCompare((s) => s.toggle);
  const blocked = full && !ticked;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          // biome-ignore lint/a11y/noLabelWithoutControl: the checkbox is its child, rendered by the trigger.
          <label
            className={cn(
              "inline-flex items-center gap-1.5 text-foreground-2 text-xs",
              blocked ? "cursor-not-allowed opacity-60" : "cursor-pointer",
              className,
            )}
          />
        }
      >
        <Checkbox
          checked={ticked}
          disabled={blocked}
          tabIndex={tabIndex}
          aria-label={`Add ${name} to compare`}
          onCheckedChange={() => toggle({ repo, name })}
        />
        Compare
      </TooltipTrigger>
      <TooltipContent>
        {blocked
          ? `Compare up to ${MAX_COMPARE} models. Remove one first.`
          : "Add to compare"}
      </TooltipContent>
    </Tooltip>
  );
}
