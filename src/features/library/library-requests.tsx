import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { servedLabel } from "@/domain/server";
import { endpointUrl } from "@/domain/settings";
import { useSettings } from "@/queries/settings";
import { useLayout } from "@/state/layout";
import { useServer } from "@/state/server";
import { useRequests } from "./use-requests";

const HEAD = "h-7 text-muted-foreground text-xs";

/** The latest answers from the log, newest first. */
export function LibraryRequests() {
  const requests = useRequests();
  const status = useServer((s) => s.status);
  const settings = useSettings();
  const shown = requests.slice(0, 8);
  const single =
    status.state !== "stopped" && status.model.mode === "single"
      ? servedLabel(status.model)
      : null;
  const endpoint =
    status.state === "stopped"
      ? settings.data
        ? endpointUrl(settings.data.server)
        : null
      : endpointUrl(status.model);

  return (
    <section aria-label="Recently used by your apps" className="min-w-0">
      <div className="flex items-baseline justify-between">
        <h2 className="font-semibold text-[15px]">
          Recently used by your apps
        </h2>
        <Button
          variant="link"
          className="h-auto p-0 text-[12.5px]"
          onClick={() => useLayout.getState().showLogs()}
        >
          Open in log
        </Button>
      </div>
      {shown.length === 0 ? (
        <p className="py-3 text-muted-foreground">
          No requests yet.
          {endpoint ? (
            <>
              {" "}
              Point an app at <span className="font-mono">{endpoint}</span>.
            </>
          ) : null}
        </p>
      ) : (
        <Table className="mt-2">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className={`${HEAD} w-16 pl-0`}>Time</TableHead>
              <TableHead className={HEAD}>Model</TableHead>
              <TableHead className={`${HEAD} text-right`}>In</TableHead>
              <TableHead className={`${HEAD} text-right`}>Out</TableHead>
              <TableHead className={`${HEAD} pr-0 text-right`}>Tok/s</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((request) => (
              <TableRow
                key={`${request.model ?? ""}:${request.task}:${request.atMs}`}
                className="h-[29px]"
              >
                <TableCell className="whitespace-nowrap py-0 pl-0 font-mono text-muted-foreground text-xs">
                  {new Date(request.atMs).toLocaleTimeString("en-GB", {
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: false,
                  })}
                </TableCell>
                <TableCell className="max-w-56 truncate py-0 font-mono text-xs">
                  {request.model ?? single ?? "—"}
                </TableCell>
                <TableCell className="py-0 text-right font-mono text-foreground-2 text-xs tabular-nums">
                  {request.promptTokens.toLocaleString("en")}
                </TableCell>
                <TableCell className="py-0 text-right font-mono text-foreground-2 text-xs tabular-nums">
                  {request.generatedTokens.toLocaleString("en")}
                </TableCell>
                <TableCell className="py-0 pr-0 text-right font-mono text-xs tabular-nums">
                  {request.tokensPerSecond.toFixed(1)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
