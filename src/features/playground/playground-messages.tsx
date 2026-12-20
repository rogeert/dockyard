import {
  ChevronRightIcon,
  LoaderCircleIcon,
  MessageSquareDashedIcon,
  RotateCwIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  formatReplyStats,
  type PlaygroundMessage,
  splitFences,
  thoughtLabel,
} from "@/domain/playground";
import { usePlaygroundContext } from "./playground";

type Reply = PlaygroundMessage & { role: "assistant" };

/** Within this many pixels of the end counts as following the reply. */
const FOLLOW_SLACK = 48;

/**
 * The conversation. It follows a streaming reply to the bottom until the
 * person scrolls up, and offers a way back down.
 */
export function PlaygroundMessages() {
  const { conversation, streaming, target, retry, ready } =
    usePlaygroundContext();
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [away, setAway] = useState(false);
  const { messages } = conversation;
  const last = messages.at(-1);
  const progress =
    last?.role === "assistant"
      ? last.text.length + last.reasoning.length
      : (last?.text.length ?? 0);

  const toEnd = () => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  // A new message always brings the end into view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when a message is added
  useEffect(() => {
    following.current = true;
    setAway(false);
    toEnd();
  }, [messages.length]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs as the reply grows
  useEffect(() => {
    if (following.current) toEnd();
  }, [progress]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const near =
      el.scrollHeight - el.scrollTop - el.clientHeight < FOLLOW_SLACK;
    following.current = near;
    setAway(!near);
  };

  return (
    <div className="relative min-h-0 flex-1">
      <section
        ref={scroller}
        onScroll={onScroll}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must take focus
        tabIndex={0}
        aria-label="Conversation"
        className="h-full overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-inset"
      >
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-7 text-center">
            <MessageSquareDashedIcon
              aria-hidden="true"
              className="size-6 text-muted-foreground"
            />
            <p className="max-w-sm text-muted-foreground text-sm">
              {target
                ? `Write a message to try ${target.label}. The chat is saved on this computer.`
                : "Pick a model to start."}
            </p>
          </div>
        ) : (
          <ol className="mx-auto flex w-full max-w-[820px] flex-col gap-6 px-7 py-6">
            {messages.map((message, index) => (
              <li key={message.id} className="flex flex-col">
                {message.role === "user" ? (
                  <UserMessage text={message.text} />
                ) : (
                  <AssistantMessage
                    reply={message}
                    onRetry={
                      ready && index === messages.length - 1 ? retry : null
                    }
                  />
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
      {away && streaming ? (
        <Button
          size="sm"
          variant="outline"
          className="-translate-x-1/2 absolute bottom-3 left-1/2 bg-background"
          onClick={() => {
            following.current = true;
            setAway(false);
            toEnd();
          }}
        >
          Jump to latest
        </Button>
      ) : null}
      <FinishedAnnouncement />
    </div>
  );
}

/** Tells screen readers a reply ended, without reading it out as it streams. */
function FinishedAnnouncement() {
  const { conversation } = usePlaygroundContext();
  const last = conversation.messages.at(-1);
  const text =
    last?.role === "assistant"
      ? last.phase.kind === "done"
        ? "Reply finished."
        : last.phase.kind === "error"
          ? `Reply failed. ${last.phase.message}`
          : last.phase.kind === "stopped"
            ? "Reply stopped."
            : ""
      : "";
  return (
    <p role="status" className="sr-only">
      {text}
    </p>
  );
}

function UserMessage({ text }: { text: string }) {
  return (
    <div className="max-w-[85%] self-end whitespace-pre-wrap break-words rounded-[10px] bg-pane px-3.5 py-2.5 text-sm leading-relaxed">
      {text}
    </div>
  );
}

function AssistantMessage({
  reply,
  onRetry,
}: {
  reply: Reply;
  onRetry: (() => void) | null;
}) {
  const waiting =
    reply.phase.kind === "streaming" &&
    reply.text === "" &&
    reply.reasoning === "";
  return (
    <div className="flex flex-col gap-2">
      {reply.reasoning === "" ? null : <Reasoning reply={reply} />}
      {reply.text === "" ? null : <PlainText text={reply.text} />}
      {waiting ? (
        <p className="flex items-center gap-2 text-muted-foreground text-sm">
          <LoaderCircleIcon
            aria-hidden="true"
            className="size-3.5 motion-safe:animate-spin"
          />
          Waiting for {reply.model}…
        </p>
      ) : null}
      <ReplyFooter reply={reply} onRetry={onRetry} />
    </div>
  );
}

function ReplyFooter({
  reply,
  onRetry,
}: {
  reply: Reply;
  onRetry: (() => void) | null;
}) {
  const { phase } = reply;
  switch (phase.kind) {
    case "streaming":
      return reply.text === "" ? null : (
        <p className="text-muted-foreground text-xs">
          {reply.model} · Esc to stop
        </p>
      );
    case "done":
      return (
        <p className="text-muted-foreground text-xs tabular-nums">
          {reply.model} · {formatReplyStats(phase.stats)}
        </p>
      );
    case "stopped":
      return (
        <div className="flex items-center gap-3 text-muted-foreground text-xs">
          <span>{reply.model} · Stopped</span>
          {onRetry ? <RetryButton onRetry={onRetry} /> : null}
        </div>
      );
    case "error":
      return (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="break-words text-destructive text-sm">
            {phase.message}
          </p>
          {onRetry ? <RetryButton onRetry={onRetry} /> : null}
        </div>
      );
  }
}

function RetryButton({ onRetry }: { onRetry: () => void }) {
  return (
    <Button size="xs" variant="outline" onClick={onRetry}>
      <RotateCwIcon />
      Retry
    </Button>
  );
}

/** What the model thought, collapsed unless the person opens it. */
function Reasoning({ reply }: { reply: Reply }) {
  const streaming = reply.phase.kind === "streaming";
  const thinking = streaming && reply.thoughtMs === null;
  return (
    <Collapsible className="group/thought flex flex-col gap-1.5">
      <CollapsibleTrigger className="flex w-fit items-center gap-1 rounded-md text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/60">
        <ChevronRightIcon
          aria-hidden="true"
          className="size-3.5 transition-transform motion-reduce:transition-none group-data-[panel-open]/thought:rotate-90"
        />
        {thoughtLabel(reply.thoughtMs, streaming)}
        {thinking ? (
          <LoaderCircleIcon
            aria-hidden="true"
            className="size-3 motion-safe:animate-spin"
          />
        ) : null}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <p className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words border-l-2 pl-3 text-muted-foreground text-xs leading-relaxed">
          {reply.reasoning}
        </p>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Plain text that keeps its line breaks, with code fences in monospace. */
function PlainText({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2 text-sm leading-relaxed">
      {splitFences(text).map((segment, index) =>
        segment.kind === "code" ? (
          <pre
            // Segments only grow at the end, so the position is a stable key.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            key={index}
            className="overflow-x-auto rounded-md border bg-pane px-3 py-2 font-mono text-xs leading-relaxed"
          >
            {segment.text}
          </pre>
        ) : (
          <p
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            key={index}
            className="whitespace-pre-wrap break-words"
          >
            {segment.text}
          </p>
        ),
      )}
    </div>
  );
}
