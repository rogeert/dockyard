import { CheckIcon, CopyIcon, PlayIcon } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { endpointUrl } from "@/domain/settings";
import { useSettings } from "@/queries/settings";
import { useLayout } from "@/state/layout";

/**
 * The server docked along the bottom of every screen but Home. Until the
 * sidecar lands it can only show the stopped state, with Start explaining why
 * it is unavailable rather than pretending.
 */
export function ServerDock() {
  const settings = useSettings();
  const showSection = useLayout((s) => s.showSection);
  const [copied, setCopied] = useState(false);
  const endpoint = settings.data ? endpointUrl(settings.data.server) : null;

  const copy = async () => {
    if (!endpoint) return;
    await navigator.clipboard.writeText(endpoint);
    setCopied(true);
  };

  return (
    <section
      aria-label="Server"
      className="flex h-[50px] shrink-0 items-center gap-3.5 border-t bg-pane px-4"
    >
      <Badge variant="secondary" className="rounded-sm">
        Stopped
      </Badge>
      <span className="font-semibold">No model loaded</span>
      {endpoint ? (
        <span className="font-mono text-muted-foreground text-xs">
          {endpoint}
        </span>
      ) : null}
      {endpoint ? (
        <Button
          variant="outline"
          size="xs"
          onClick={copy}
          aria-label="Copy endpoint"
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? "Copied" : "Copy"}
        </Button>
      ) : null}
      <div className="flex-1" />
      <Button variant="ghost" size="sm" onClick={() => showSection("home")}>
        Open Home
      </Button>
      <Tooltip>
        <TooltipTrigger render={<span />}>
          <Button size="sm" disabled>
            <PlayIcon />
            Start
          </Button>
        </TooltipTrigger>
        <TooltipContent>Add a model first</TooltipContent>
      </Tooltip>
    </section>
  );
}
