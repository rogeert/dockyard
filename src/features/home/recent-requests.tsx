import { Shortcut } from "@/components/shortcut";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { RequestTiming } from "@/domain/server";
import { SHORTCUTS } from "@/domain/shortcuts";
import { useLayout } from "@/state/layout";
import { Card, CardHead } from "./card";

const HEAD = "h-7 bg-pane text-muted-foreground text-xs";

/** The latest answers from the log; the log does not carry the request path. */
export function RecentRequests({
  requests,
  endpoint,
}: {
  requests: RequestTiming[];
  endpoint: string | null;
}) {
  const shown = requests.slice(0, 10);
  // Bars compare the rows on screen, so the fastest one always fills up.
  const fastest = Math.max(1, ...shown.map((r) => r.tokensPerSecond));
  return (
    <Card label="Recent requests" className="flex flex-col">
      <CardHead title="Recent requests" note="from llama-server">
        <Button
          variant="ghost"
          className="h-6 px-2 text-foreground-2"
          onClick={() => useLayout.getState().showLogs()}
        >
          Open logs
          <Shortcut keys={SHORTCUTS.logs} />
        </Button>
      </CardHead>
      {shown.length === 0 ? (
        <p className="m-0 px-3.5 py-4 text-muted-foreground">
          No requests yet.
          {endpoint ? (
            <>
              {" "}
              Point an app at <span className="font-mono">{endpoint}</span>.
            </>
          ) : null}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className={`${HEAD} w-24 pl-3.5`}>Time</TableHead>
              <TableHead className={HEAD}>Model</TableHead>
              <TableHead className={`${HEAD} text-right`}>Prompt</TableHead>
              <TableHead className={`${HEAD} text-right`}>Generated</TableHead>
              <TableHead className={`${HEAD} w-40 pr-3.5 text-right`}>
                Tokens/s
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((request) => (
              <TableRow
                key={`${request.model ?? ""}:${request.task}:${request.atMs}`}
                className="h-8"
              >
                <TableCell className="whitespace-nowrap py-0 pl-3.5 font-mono text-foreground-2 text-xs">
                  {new Date(request.atMs).toLocaleTimeString("en-GB", {
                    hour12: false,
                  })}
                </TableCell>
                <TableCell className="max-w-48 truncate py-0 font-mono text-xs">
                  {request.model ?? "—"}
                </TableCell>
                <TableCell className="py-0 text-right tabular-nums">
                  {request.promptTokens.toLocaleString("en")}
                </TableCell>
                <TableCell className="py-0 text-right tabular-nums">
                  {request.generatedTokens.toLocaleString("en")}
                </TableCell>
                <TableCell className="py-0 pr-3.5">
                  <span className="flex items-center justify-end gap-2 tabular-nums">
                    <span
                      aria-hidden="true"
                      className="h-1 w-14 shrink-0 rounded-full bg-rail"
                    >
                      <span
                        className="block h-1 rounded-full bg-primary"
                        style={{
                          width: `${(request.tokensPerSecond / fastest) * 100}%`,
                        }}
                      />
                    </span>
                    <span className="w-10 text-right">
                      {request.tokensPerSecond.toFixed(1)}
                    </span>
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Card>
  );
}
