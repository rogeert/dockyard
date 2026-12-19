import { Button } from "@/components/ui/button";
import { formatLogTime, type LogLevel } from "@/domain/logs";
import { useParsedLogs } from "@/lib/use-parsed-logs";
import { cn } from "@/lib/utils";
import { useLayout } from "@/state/layout";

/** Lines shown; the Logs tab holds the rest. */
const RECENT = 6;

const TONES: Record<LogLevel, string> = {
  info: "text-muted-foreground",
  warn: "text-warning",
  error: "text-destructive",
};

const CODES: Record<LogLevel, string> = {
  info: "INF",
  warn: "WRN",
  error: "ERR",
};

/**
 * The last few lines under the other tabs, on the page's own light surface.
 * A line opens in the Logs tab.
 */
export function RecentOutput() {
  const all = useParsedLogs();
  const showLogs = useLayout((s) => s.showLogs);
  const lines = all.slice(-RECENT);
  return (
    <section
      aria-label="Recent output"
      className="flex shrink-0 flex-col border-t bg-pane"
    >
      <div className="flex h-9 items-center gap-2 px-5">
        <h2 className="flex-1 font-semibold text-[12.5px]">Recent output</h2>
        <Button variant="ghost" size="xs" onClick={() => showLogs()}>
          Open logs
        </Button>
      </div>
      {lines.length === 0 ? (
        <p className="px-5 pb-3 text-muted-foreground text-xs">
          Nothing yet. The server's output appears here once it starts.
        </p>
      ) : (
        <ul className="pb-2">
          {lines.map((line) => (
            <li key={line.seq}>
              <button
                type="button"
                title="Open in the logs"
                onClick={() => showLogs(line.seq)}
                className="flex h-6 w-full items-center gap-3 px-5 text-left font-mono text-[11.5px] outline-none hover:bg-rail focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <span className="w-[68px] shrink-0 text-muted-foreground tabular-nums">
                  {formatLogTime(line.atMs)}
                </span>
                <span
                  className={cn(
                    "w-[26px] shrink-0 font-medium",
                    TONES[line.level],
                  )}
                >
                  {CODES[line.level]}
                </span>
                <span className="truncate text-foreground-2">
                  {line.message}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
