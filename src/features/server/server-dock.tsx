import { PlayIcon } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { UnavailableAction } from "@/components/unavailable-action";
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
  const endpoint = settings.data ? endpointUrl(settings.data.server) : null;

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
      {endpoint ? <CopyButton text={endpoint} label="Copy endpoint" /> : null}
      <div className="flex-1" />
      <Button variant="ghost" size="sm" onClick={() => showSection("home")}>
        Open Home
      </Button>
      <UnavailableAction reason="Add a model first" size="sm">
        <PlayIcon />
        Start
      </UnavailableAction>
    </section>
  );
}
