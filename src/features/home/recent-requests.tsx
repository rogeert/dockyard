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
import { useLayout } from "@/state/layout";
import { Card, CardHead } from "./card";

/** The latest answers from the log; the log does not carry the request path. */
export function RecentRequests({
  requests,
  endpoint,
}: {
  requests: RequestTiming[];
  endpoint: string | null;
}) {
  const shown = requests.slice(0, 6);
  return (
    <Card label="Recent requests">
      <CardHead title="Recent requests" note="from apps using the endpoint">
        {requests.length > 0 ? (
          <Button
            variant="ghost"
            size="xs"
            onClick={() =>
              useLayout.setState({ section: "server", serverTab: "requests" })
            }
          >
            See all
          </Button>
        ) : null}
      </CardHead>
      {shown.length === 0 ? (
        <p className="m-0 px-3.5 pt-1 pb-4 text-muted-foreground">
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
            <TableRow>
              <TableHead className="text-muted-foreground text-xs">
                When
              </TableHead>
              <TableHead className="text-muted-foreground text-xs">
                Model
              </TableHead>
              <TableHead className="text-right text-muted-foreground text-xs">
                Tokens
              </TableHead>
              <TableHead className="text-right text-muted-foreground text-xs">
                Speed
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((request) => (
              <TableRow
                key={`${request.model ?? ""}:${request.task}:${request.atMs}`}
              >
                <TableCell className="whitespace-nowrap text-muted-foreground text-xs tabular-nums">
                  {new Date(request.atMs).toLocaleTimeString("en-GB", {
                    hour12: false,
                  })}
                </TableCell>
                <TableCell className="max-w-40 truncate font-mono text-xs">
                  {request.model ?? "—"}
                </TableCell>
                <TableCell
                  className="text-right tabular-nums"
                  title={`${request.promptTokens.toLocaleString("en")} prompt, ${request.generatedTokens.toLocaleString("en")} generated`}
                >
                  {request.generatedTokens.toLocaleString("en")}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {request.tokensPerSecond.toFixed(1)} tok/s
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Card>
  );
}
