import { RequestModel } from "@/components/request-model";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatRequestDuration, formatSpeed } from "@/domain/requests";
import type { RequestTiming } from "@/domain/server";
import { useLayout } from "@/state/layout";
import { Card, CardHead } from "./card";

/** The latest answers from the log; the log does not carry the request path. */
export function RecentRequests({
  requests,
  servedName,
  endpoint,
}: {
  requests: RequestTiming[];
  servedName: string | null;
  endpoint: string | null;
}) {
  const shown = requests.slice(0, 5);
  return (
    <Card label="Recent requests">
      <div className="px-4 py-3">
        <CardHead title="Recent requests" note="from apps using the endpoint">
          {requests.length > 0 ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                useLayout.setState({ section: "server", serverTab: "requests" })
              }
            >
              See all
            </Button>
          ) : null}
        </CardHead>
      </div>
      {shown.length === 0 ? (
        <p className="px-4 pb-4 text-muted-foreground">
          No requests yet.
          {endpoint ? (
            <>
              {" "}
              Point an app at{" "}
              <span className="font-mono text-xs">{endpoint}</span> and they
              appear here.
            </>
          ) : null}
        </p>
      ) : (
        <Table className="min-w-lg table-fixed text-[13px]">
          <TableHeader>
            <TableRow>
              <TableHead className="w-24">Time</TableHead>
              <TableHead>Model</TableHead>
              <TableHead className="w-20 text-right">Prompt</TableHead>
              <TableHead className="w-20 text-right">Output</TableHead>
              <TableHead className="w-20 text-right">Tok/s</TableHead>
              <TableHead className="w-24 text-right">Duration</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((request) => (
              <TableRow
                key={`${request.model ?? ""}:${request.task}:${request.atMs}`}
              >
                <TableCell className="text-muted-foreground tabular-nums">
                  {new Date(request.atMs).toLocaleTimeString("en-GB", {
                    hour12: false,
                  })}
                </TableCell>
                <TableCell>
                  <RequestModel model={request.model} servedName={servedName} />
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {request.promptTokens.toLocaleString("en")}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {request.generatedTokens.toLocaleString("en")}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatSpeed(request.tokensPerSecond)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatRequestDuration(request.durationMs)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Card>
  );
}
