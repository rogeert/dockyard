import { createContext, type ReactNode, use, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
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
import {
  ALL_MODELS,
  busiestModel,
  compactCount,
  filterRequests,
  formatRequestDuration,
  formatSpeed,
  pageOf,
  requestKey,
  requestModelChoices,
  requestModelName,
} from "@/domain/requests";
import {
  type RequestStats,
  type RequestTiming,
  requestStats,
} from "@/domain/server";
import { endpointUrl } from "@/domain/settings";
import { useSettings } from "@/queries/settings";
import { useRequestTimings } from "@/state/requests";
import { useServer } from "@/state/server";
import { SectionCard, SectionHeading } from "./section-card";

/** Rows drawn at first, and added by each "Show more". */
const PAGE = 100;

type PanelContext = {
  /** Every request of this run, newest first. */
  requests: RequestTiming[];
  /** Requests that match the model filter. */
  shown: RequestTiming[];
  /** Totals over all requests, so the tiles ignore the filter. */
  stats: RequestStats;
  servedName: string | null;
  filter: string;
  setFilter: (key: string) => void;
};

const PanelState = createContext<PanelContext | null>(null);

function usePanel(): PanelContext {
  const context = use(PanelState);
  if (!context) {
    throw new Error("Requests parts must be inside <RequestsPanel>.");
  }
  return context;
}

/** Owns the requests and the model filter; the caller arranges the parts. */
export function RequestsPanel({ children }: { children: ReactNode }) {
  const { requests, servedName } = useRequestTimings();
  const [filter, setFilter] = useState(ALL_MODELS);
  const stats = useMemo(() => requestStats(requests), [requests]);
  const choices = useMemo(
    () => requestModelChoices(stats, servedName),
    [stats, servedName],
  );
  // A filter for a model that has no requests any more falls back to all.
  const active = choices.some((c) => c.key === filter) ? filter : ALL_MODELS;
  const shown = useMemo(
    () => filterRequests(requests, active),
    [requests, active],
  );
  return (
    <PanelState
      value={{
        requests,
        shown,
        stats,
        servedName,
        filter: active,
        setFilter,
      }}
    >
      <div className="flex flex-col gap-3.5">{children}</div>
    </PanelState>
  );
}

/** Requests, average speed, tokens out and the busiest model. */
export function RequestsSummary() {
  const { stats, servedName, requests } = usePanel();
  const busiest = busiestModel(stats, servedName);
  const none = requests.length === 0;
  const tiles = [
    { label: "Requests", value: none ? "0" : compactCount(stats.count) },
    {
      label: "Average speed",
      value: formatSpeed(stats.averageTokensPerSecond),
      unit: stats.averageTokensPerSecond > 0 ? "tok/s" : undefined,
    },
    {
      label: "Tokens out",
      value: compactCount(stats.generatedTokens),
      title: `${stats.promptTokens.toLocaleString("en")} prompt tokens in`,
    },
    {
      label: "Busiest model",
      value: busiest?.name ?? "—",
      mono: true,
      unit: busiest ? `${busiest.count} requests` : undefined,
    },
  ];
  return (
    <section
      aria-label="Request summary"
      className="grid grid-cols-2 gap-3 lg:grid-cols-4"
    >
      {tiles.map((tile) => (
        <div
          key={tile.label}
          title={tile.title}
          className="flex min-w-0 flex-col gap-0.5 rounded-[10px] border bg-background px-4 py-3"
        >
          <span className="text-muted-foreground text-xs">{tile.label}</span>
          <span
            className={
              tile.mono
                ? "truncate font-medium font-mono text-[15px] leading-[30px]"
                : "font-heading font-semibold text-[23px] tabular-nums tracking-tight"
            }
          >
            {tile.value}
          </span>
          <span className="h-4 truncate text-muted-foreground text-xs">
            {tile.unit ?? ""}
          </span>
        </div>
      ))}
    </section>
  );
}

/** Choose one model's requests, or all of them. */
export function RequestsFilter() {
  const { stats, servedName, filter, setFilter } = usePanel();
  const choices = requestModelChoices(stats, servedName);
  const items = [
    { value: ALL_MODELS, label: "All models" },
    ...choices.map((c) => ({ value: c.key, label: c.name })),
  ];
  return (
    <Select
      value={filter}
      items={items}
      onValueChange={(value) => {
        if (typeof value === "string") setFilter(value);
      }}
    >
      <SelectTrigger
        aria-label="Filter by model"
        size="sm"
        className="w-52 font-mono text-xs"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const HEAD = "text-muted-foreground text-xs";

/** The requests, newest first. Long lists show a page at a time. */
export function RequestsTable({ children }: { children?: ReactNode }) {
  const { shown, requests, servedName } = usePanel();
  const [count, setCount] = useState(PAGE);
  const { visible, remaining } = pageOf(shown, count);
  return (
    <SectionCard label="Requests" className="gap-0 p-0">
      <div className="px-3.5 py-2.5">
        <SectionHeading
          note="since the server started, newest first"
          aside={children}
        >
          Requests
        </SectionHeading>
      </div>
      {requests.length === 0 ? (
        <RequestsEmpty />
      ) : (
        <>
          <Table className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead className={`${HEAD} w-20`}>Time</TableHead>
                <TableHead className={HEAD}>Model</TableHead>
                <TableHead className={`${HEAD} w-16 text-right`}>
                  Prompt
                </TableHead>
                <TableHead className={`${HEAD} w-16 text-right`}>
                  Output
                </TableHead>
                <TableHead className={`${HEAD} w-28 text-right`}>
                  Speed
                </TableHead>
                <TableHead className={`${HEAD} w-20 text-right`}>
                  Duration
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((request) => (
                <TableRow key={requestKey(request)}>
                  <TableCell className="whitespace-nowrap text-muted-foreground text-xs tabular-nums">
                    {new Date(request.atMs).toLocaleTimeString("en-GB", {
                      hour12: false,
                    })}
                  </TableCell>
                  <TableCell
                    className="truncate font-mono text-xs"
                    title={requestModelName(request.model, servedName)}
                  >
                    {requestModelName(request.model, servedName)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {request.promptTokens.toLocaleString("en")}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {request.generatedTokens.toLocaleString("en")}
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {formatSpeed(request.tokensPerSecond)}
                    {request.tokensPerSecond > 0 ? (
                      <span className="font-normal text-muted-foreground text-xs">
                        {" "}
                        tok/s
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground tabular-nums">
                    {formatRequestDuration(request.durationMs)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex items-center gap-3 border-t px-3.5 py-2 text-muted-foreground text-xs">
            <span className="tabular-nums">
              Showing {visible.length.toLocaleString("en")} of{" "}
              {shown.length.toLocaleString("en")}
            </span>
            {remaining > 0 ? (
              <Button
                variant="outline"
                size="xs"
                onClick={() => setCount(count + PAGE)}
              >
                Show {Math.min(PAGE, remaining)} more
              </Button>
            ) : null}
          </div>
        </>
      )}
    </SectionCard>
  );
}

function RequestsEmpty() {
  const status = useServer((s) => s.status);
  const settings = useSettings();
  const url =
    status.state !== "stopped"
      ? endpointUrl(status.model)
      : settings.data
        ? endpointUrl(settings.data.server)
        : null;
  return (
    <p className="m-0 px-3.5 pt-1 pb-5 text-muted-foreground text-sm">
      No requests yet.{" "}
      {url ? (
        <>
          Point an app at <span className="font-mono">{url}</span> and its
          requests appear here. Connect one from the Endpoint tab.
        </>
      ) : (
        "Start the server and point an app at it."
      )}
    </p>
  );
}
