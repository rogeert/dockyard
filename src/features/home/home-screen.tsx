import {
  ActivityIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  PlayIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { endpointUrl } from "@/domain/settings";
import { useSettings } from "@/queries/settings";

const READINGS = [
  "CPU",
  "Memory",
  "GPU",
  "GPU memory",
  "Models drive",
  "GPU temperature",
] as const;

export function HomeScreen() {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3.5 overflow-auto px-[26px] py-[22px]">
      <h1 className="font-bold text-2xl">Home</h1>
      <HomeServer />
      <section aria-label="Usage" className="grid grid-cols-3 gap-3">
        {READINGS.map((label) => (
          <Reading key={label} label={label} />
        ))}
      </section>
      <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-3">
        <Panel title="Recent requests">
          <Empty className="py-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ActivityIcon />
              </EmptyMedia>
              <EmptyTitle>No requests yet</EmptyTitle>
              <EmptyDescription>
                Requests from apps using the endpoint appear here while the
                server runs.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </Panel>
        <Panel title="Downloads">
          <Empty className="py-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <DownloadIcon />
              </EmptyMedia>
              <EmptyTitle>Nothing downloading</EmptyTitle>
              <EmptyDescription>
                Models you download from Discover show their progress here.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </Panel>
      </div>
    </div>
  );
}

function HomeServer() {
  const settings = useSettings();
  const [copied, setCopied] = useState(false);
  const endpoint = settings.data ? endpointUrl(settings.data.server) : null;

  return (
    <section
      aria-label="Server"
      className="flex items-center gap-5 rounded-[10px] border bg-pane px-[18px] py-4"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-center gap-2.5">
          <Badge variant="secondary" className="rounded-sm">
            Stopped
          </Badge>
          {endpoint ? (
            <>
              <span className="font-mono text-muted-foreground text-xs">
                {endpoint}
              </span>
              <Button
                variant="outline"
                size="xs"
                aria-label="Copy endpoint"
                onClick={async () => {
                  await navigator.clipboard.writeText(endpoint);
                  setCopied(true);
                }}
              >
                {copied ? <CheckIcon /> : <CopyIcon />}
                {copied ? "Copied" : "Copy"}
              </Button>
            </>
          ) : null}
        </div>
        <h2 className="font-bold text-[22px]">No model loaded</h2>
        <p className="text-muted-foreground text-sm">
          Memory and GPU are free while the server is stopped.
        </p>
      </div>
      <Tooltip>
        <TooltipTrigger render={<span />}>
          <Button
            size="lg"
            className="h-[52px] rounded-[10px] px-[22px] text-[15px]"
            disabled
          >
            <PlayIcon />
            Start server
          </Button>
        </TooltipTrigger>
        <TooltipContent>Add a model first</TooltipContent>
      </Tooltip>
    </section>
  );
}

function Reading({ label }: { label: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-[10px] border px-4 py-3.5">
      <span className="text-muted-foreground text-xs">{label}</span>
      <span className="font-heading font-semibold text-2xl tabular-nums">
        —
      </span>
      <span className="text-muted-foreground text-xs">Not measured yet</span>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col rounded-[10px] border">
      <h2 className="px-3.5 pt-3 pb-1 font-semibold text-sm">{title}</h2>
      {children}
    </section>
  );
}
