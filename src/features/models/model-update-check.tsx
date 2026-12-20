import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { checkSummary } from "@/domain/model-updates";
import { useCheckModelUpdates } from "@/queries/model-updates";

/** An icon button that asks Hugging Face now, and reports in a few words. */
export function ModelUpdateCheck({
  onResult,
}: {
  onResult: (message: string | null) => void;
}) {
  const check = useCheckModelUpdates();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Check for model updates"
            disabled={check.isPending}
            onClick={() => {
              onResult(null);
              check.mutate(undefined, {
                onSuccess: (result) =>
                  onResult(checkSummary(result.updates.length)),
                onError: (error) =>
                  onResult(`Could not check for updates. ${error.message}`),
              });
            }}
          />
        }
      >
        <RefreshCwIcon className={check.isPending ? "animate-spin" : ""} />
      </TooltipTrigger>
      <TooltipContent>
        {check.isPending ? "Checking Hugging Face…" : "Check for model updates"}
      </TooltipContent>
    </Tooltip>
  );
}
