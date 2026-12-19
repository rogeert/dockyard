import { Checkbox } from "@/components/ui/checkbox";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { MAX_COMPARE } from "@/domain/compare";
import { useCompare } from "./compare-store";

/** The "Add to compare" checkbox; a fourth model is blocked with a reason. */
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
  const box = (
    <Checkbox
      checked={ticked}
      disabled={blocked}
      tabIndex={tabIndex}
      aria-label={`Add ${name} to compare`}
      onCheckedChange={() => toggle({ repo, name })}
      className={className}
    />
  );
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex" />}>
        {box}
      </TooltipTrigger>
      <TooltipContent>
        {blocked
          ? `Compare up to ${MAX_COMPARE} models. Remove one first.`
          : "Add to compare"}
      </TooltipContent>
    </Tooltip>
  );
}
