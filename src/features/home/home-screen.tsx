import { ActivityIcon, DownloadIcon } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { DownloadRow } from "@/components/download-row";
import {
  LoadedModels,
  ServeModeSwitch,
  ServerStartStop,
  ServerStatusBadge,
  ServerUptime,
  useServerControl,
} from "@/components/server-controls";
import { Sparkline } from "@/components/sparkline";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatBytes } from "@/domain/bytes";
import { modelQuant, modelTitle } from "@/domain/models";
import {
  isRouter,
  type RequestTiming,
  requestTimings,
  servedModelId,
} from "@/domain/server";
import { endpointUrl } from "@/domain/settings";
import { type Reading, readings, series } from "@/domain/system";
import { watchVisibility } from "@/lib/tauri/window";
import { useModelScan } from "@/queries/models";
import { useSettings } from "@/queries/settings";
import { useSystemSamples } from "@/queries/system";
import { useDownloads } from "@/state/downloads";
import { useLayout } from "@/state/layout";
import { useServer, useServerPrefs } from "@/state/server";
import { useSystem } from "@/state/system";

export function HomeScreen() {
  // Stop sampling while the window sits hidden in the tray.
  const [visible, setVisible] = useState(true);
  useEffect(() => watchVisibility(setVisible), []);
  useSystemSamples(visible);
  const history = useSystem((s) => s.history);
  const latest = history.at(-1) ?? null;
  // Parsing the log is the costly part; redo it only when lines arrive,
  // not on every usage sample.
  const logs = useServer((s) => s.logs);
  const requests = useMemo(() => requestTimings(logs), [logs]);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3.5 overflow-auto rounded-[14px] bg-background px-7 py-6">
      <h1 className="font-bold text-2xl">Home</h1>
      <HomeServer requests={requests} />
      <section aria-label="Usage" className="grid grid-cols-3 gap-3">
        {readings(latest).map((reading) => (
          <ReadingTile
            key={reading.key}
            reading={reading}
            history={series(history, reading.key)}
          />
        ))}
      </section>
      <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-3">
        <Panel title="Recent requests">
          <RecentRequests requests={requests} />
        </Panel>
        <Panel title="Downloads">
          <HomeDownloads />
        </Panel>
      </div>
    </div>
  );
}

/** The server, with a model picker and one Start or Stop button. */
function HomeServer({ requests }: { requests: RequestTiming[] }) {
  const settings = useSettings();
  const scan = useModelScan();
  const served = useServer((s) => s.status);
  const lastModelId = useServerPrefs((s) => s.lastModelId);
  const [picked, setPicked] = useState<string | null>(null);
  const models = (scan.data?.models ?? []).filter((model) => model.complete);
  const choice =
    picked ?? servedModelId(served) ?? lastModelId ?? models[0]?.id ?? null;
  const control = useServerControl(choice);
  const { status, mode } = control;
  const routerRunning = status.state === "running" && isRouter(status);
  const endpoint =
    status.state === "stopped"
      ? settings.data
        ? endpointUrl(settings.data.server)
        : null
      : endpointUrl(status.model);
  const items = Object.fromEntries(
    models.map((model) => [model.id, modelTitle(model)]),
  );

  return (
    <section
      aria-label="Server"
      className="flex items-center gap-5 rounded-[10px] border bg-pane px-[18px] py-4"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-center gap-2.5">
          <ServerStatusBadge status={status} />
          {endpoint ? (
            <span className="font-mono text-muted-foreground text-xs">
              {endpoint}
            </span>
          ) : null}
          {endpoint && status.state === "running" ? (
            <CopyButton text={endpoint} label="Copy endpoint" />
          ) : null}
          <ServerUptime status={status} />
          <ServerActivity requests={requests} />
          <span className="flex-1" />
          <ServeModeSwitch />
        </div>
        {mode === "router" && models.length > 0 ? (
          <h2 className="px-1 font-bold font-heading text-[22px]">
            All {models.length} installed{" "}
            {models.length === 1 ? "model" : "models"}
          </h2>
        ) : models.length > 0 ? (
          <Select
            value={choice}
            items={items}
            onValueChange={(value) => {
              if (typeof value === "string") setPicked(value);
            }}
          >
            <SelectTrigger
              aria-label="Model to serve"
              className="h-10 w-full max-w-md border-transparent bg-transparent px-1 font-bold font-heading text-[22px] hover:bg-accent"
            >
              <SelectValue placeholder="Pick a model" />
            </SelectTrigger>
            <SelectContent>
              {models.map((model) => (
                <SelectItem key={model.id} value={model.id}>
                  <span className="flex w-full items-center gap-3">
                    <span className="flex-1 truncate">{modelTitle(model)}</span>
                    <span className="font-mono text-muted-foreground text-xs">
                      {modelQuant(model) ?? ""}
                    </span>
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {formatBytes(model.size)}
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <h2 className="font-bold text-[22px]">No models yet</h2>
        )}
        <p
          className={`text-sm ${status.state === "crashed" || control.error ? "text-destructive" : "text-muted-foreground"}`}
        >
          {control.error ??
            (status.state === "crashed"
              ? status.message
              : routerRunning
                ? "Apps pick a model by name; it loads on the first request. The first answer from a model waits while it loads."
                : status.state === "running"
                  ? "Apps on this computer can use the endpoint now."
                  : status.state === "starting"
                    ? isRouter(status)
                      ? "Starting the server for all models."
                      : "Loading the model into memory. Large models take a while."
                    : models.length === 0
                      ? "Download a model in Discover, or copy GGUF files into your models folder."
                      : mode === "router"
                        ? "Start the server, then apps can use any installed model by name. Models load when first asked for."
                        : "Memory and GPU are free while the server is stopped.")}
        </p>
        {routerRunning ? <LoadedModels className="max-w-xl" /> : null}
      </div>
      <ServerStartStop
        control={control}
        size="lg"
        className="h-[52px] rounded-[10px] px-[22px] text-[15px]"
      />
    </section>
  );
}

function ReadingTile({
  reading,
  history,
}: {
  reading: Reading;
  history: number[];
}) {
  return (
    <div className="flex flex-col gap-1 rounded-[10px] border px-4 py-3.5">
      <span className="text-muted-foreground text-xs">{reading.label}</span>
      <span className="font-heading font-semibold text-2xl tabular-nums">
        {reading.display}
        {reading.unit ? (
          <span className="font-normal font-sans text-muted-foreground text-sm">
            {" "}
            {reading.unit}
          </span>
        ) : null}
      </span>
      <span className="truncate text-muted-foreground text-xs">
        {reading.note}
      </span>
      {reading.value == null ? null : (
        <Sparkline values={history} className="mt-1 h-8 w-full" />
      )}
    </div>
  );
}

/** Speed of the last answer and how many were served, from the log. */
function ServerActivity({ requests }: { requests: RequestTiming[] }) {
  const status = useServer((s) => s.status);
  if (status.state !== "running") return null;
  const last = requests[0];
  return (
    <span className="text-muted-foreground text-sm tabular-nums">
      {requests.length} {requests.length === 1 ? "request" : "requests"}
      {last ? `, last at ${last.tokensPerSecond.toFixed(1)} tokens/s` : ""}
    </span>
  );
}

function RecentRequests({ requests: all }: { requests: RequestTiming[] }) {
  const requests = all.slice(0, 6);
  if (requests.length === 0) {
    return (
      <Empty className="py-8">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ActivityIcon />
          </EmptyMedia>
          <EmptyTitle>No requests yet</EmptyTitle>
          <EmptyDescription>
            Requests from apps using the endpoint appear here while the server
            runs.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  const byModel = requests.some((request) => request.model !== null);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Time</TableHead>
          {byModel ? <TableHead>Model</TableHead> : null}
          <TableHead className="text-right">Prompt</TableHead>
          <TableHead className="text-right">Generated</TableHead>
          <TableHead className="text-right">Speed</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {requests.map((request) => (
          <TableRow
            key={`${request.model ?? ""}:${request.task}:${request.atMs}`}
          >
            <TableCell className="text-muted-foreground tabular-nums">
              {new Date(request.atMs).toLocaleTimeString("en-GB", {
                hour12: false,
              })}
            </TableCell>
            {byModel ? (
              <TableCell className="max-w-40 truncate font-mono text-xs">
                {request.model ?? ""}
              </TableCell>
            ) : null}
            <TableCell className="text-right tabular-nums">
              {request.promptTokens.toLocaleString("en")} tokens
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {request.generatedTokens.toLocaleString("en")} tokens
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {request.tokensPerSecond.toFixed(1)} tokens/s
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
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

function HomeDownloads() {
  const downloads = useDownloads((s) => s.downloads);
  const showSection = useLayout((s) => s.showSection);
  if (downloads.length === 0) {
    return (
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
        <EmptyContent>
          <Button
            variant="outline"
            size="sm"
            onClick={() => showSection("discover")}
          >
            Discover models
          </Button>
        </EmptyContent>
      </Empty>
    );
  }
  return (
    <div className="flex flex-col gap-4 px-3.5 pt-1 pb-3.5">
      {downloads.map((download) => (
        <DownloadRow key={download.id} download={download} />
      ))}
    </div>
  );
}
