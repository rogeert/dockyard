import { AlertTriangleIcon } from "lucide-react";
import {
  ServerStartStop,
  useServerControl,
} from "@/components/server-controls";
import { Button } from "@/components/ui/button";
import { usePlayground } from "@/state/playground";
import { useServer } from "@/state/server";
import { usePlaygroundContext } from "./playground";

/**
 * A small notice when saving failed. The conversation carries on; the chat is
 * saved again with the next reply, or at once with Try again.
 */
export function PlaygroundSaveNotice() {
  const { saveError, retrySave } = usePlaygroundContext();
  if (saveError === null) return null;
  return (
    <div
      role="status"
      className="flex shrink-0 items-center gap-2 border-b bg-warning-soft px-6 py-2 text-warning text-xs"
    >
      <AlertTriangleIcon aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1 truncate" title={saveError}>
        This chat is not saved yet. {saveError}
      </span>
      <Button size="xs" variant="outline" onClick={retrySave}>
        Try again
      </Button>
    </div>
  );
}

const WORDS = {
  stopped: "Start the server to continue this chat.",
  starting: "The server is starting. You can keep reading.",
  stopping: "The server is stopping. Start it again once it has stopped.",
  crashed: "The server stopped unexpectedly. Start it again to continue.",
  running: "",
} as const;

/** Takes the composer's place while the server cannot answer. */
export function PlaygroundResume() {
  const status = useServer((s) => s.status);
  // A model sent here from Models is the one Start serves in one-model mode.
  const modelId = usePlayground((s) => s.modelId);
  const control = useServerControl(modelId);
  return (
    <div className="shrink-0 border-t bg-pane px-6 py-3">
      <div className="mx-auto flex w-full max-w-[820px] items-center gap-3">
        <p className="min-w-0 flex-1 text-muted-foreground text-sm">
          {WORDS[status.state]}
          {control.error ? (
            <span role="alert" className="block text-destructive text-xs">
              {control.error}
            </span>
          ) : null}
        </p>
        <ServerStartStop control={control} />
      </div>
    </div>
  );
}
