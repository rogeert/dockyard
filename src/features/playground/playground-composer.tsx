import { SendIcon, SquareIcon } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Textarea } from "@/components/ui/textarea";
import { formatShortcut } from "@/domain/shortcuts";
import { isMac } from "@/lib/platform";
import { usePlayground } from "@/state/playground";
import { usePlaygroundContext } from "./playground";

const SEND_KEYS = ["Mod", "Enter"] as const;

/** The message box. Ctrl or Cmd Enter sends; Esc stops a reply. */
export function PlaygroundComposer() {
  const { draft, setDraft, send, stop, streaming, target } =
    usePlaygroundContext();
  const box = useRef<HTMLTextAreaElement>(null);
  const focusTick = usePlayground((s) => s.composerTick);
  const canSend = target !== null && draft.trim() !== "" && !streaming;
  const sendKeys = formatShortcut(SEND_KEYS, isMac);

  // A new chat (Ctrl or Cmd N) is ready to type into at once.
  useEffect(() => {
    if (focusTick > 0) box.current?.focus();
  }, [focusTick]);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || !(isMac ? event.metaKey : event.ctrlKey)) {
      return;
    }
    // Ctrl or Cmd Enter also starts the server elsewhere; here it only sends.
    event.preventDefault();
    event.stopPropagation();
    if (canSend) send();
  };

  return (
    <div className="shrink-0 border-t px-6 py-3.5">
      <div className="mx-auto flex w-full max-w-[820px] flex-col gap-2">
        <div className="flex items-end gap-2">
          <Textarea
            ref={box}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            aria-label="Message"
            aria-keyshortcuts="Control+Enter Meta+Enter"
            placeholder="Write a message"
            rows={2}
            className="max-h-48 min-h-[60px] resize-none text-sm"
          />
          {streaming ? (
            <Button variant="outline" onClick={stop} aria-keyshortcuts="Escape">
              <SquareIcon />
              Stop
            </Button>
          ) : (
            <Button onClick={send} disabled={!canSend}>
              <SendIcon />
              Send
            </Button>
          )}
        </div>
        <p className="flex items-center gap-1.5 text-muted-foreground text-xs">
          <Kbd>{sendKeys}</Kbd> to send
          <span aria-hidden="true">·</span>
          <Kbd>Esc</Kbd> to stop
          <span aria-hidden="true">·</span>
          Enter adds a line
        </p>
      </div>
    </div>
  );
}
