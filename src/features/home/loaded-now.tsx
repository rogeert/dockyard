import { Button } from "@/components/ui/button";
import { formatBytes } from "@/domain/bytes";
import { freeSlots, slotsLabel } from "@/domain/home";
import { modelTitle } from "@/domain/models";
import { activeModels, isRouter, servedLabel } from "@/domain/server";
import { useModelScan } from "@/queries/models";
import { useModelAction } from "@/queries/server";
import { useSettings } from "@/queries/settings";
import { useLayout } from "@/state/layout";
import { useServer } from "@/state/server";
import { useSystem } from "@/state/system";
import { Card, CardHead } from "./card";
import { memoryCapacity, memorySegments } from "./memory-bar";

/** What is in memory now, with GPU memory drawn against the cap. */
export function LoadedNow({ hasModels }: { hasModels: boolean }) {
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const gpuTotal = useSystem((s) => s.history.at(-1)?.gpu?.memoryTotal ?? null);
  const settings = useSettings();
  const scan = useModelScan();
  const action = useModelAction();
  const router = settings.data?.server.mode === "router";
  const maxLoaded = settings.data?.server.router.maxLoaded ?? 1;
  const capMib = settings.data?.server.router.memoryCapMib ?? 0;
  const running = status.state === "running";
  const active = running && isRouter(status) ? activeModels(routerModels) : [];
  const loaded = router ? active.length : running ? 1 : 0;
  const free = router ? freeSlots(running, active.length, maxLoaded) : 0;

  const capacity = memoryCapacity(capMib, gpuTotal);
  const used = active.reduce((sum, m) => sum + (m.gpuMemory ?? 0), 0);
  const segments = memorySegments(
    active.map((m) => ({ id: m.id, bytes: m.gpuMemory })),
    capacity,
  );

  return (
    <Card label="Loaded models">
      <CardHead
        title="Loaded models"
        note={slotsLabel(
          router ? "router" : "single",
          running,
          loaded,
          maxLoaded,
        )}
      >
        <Button
          variant="ghost"
          className="h-6 px-2 text-foreground-2"
          onClick={() => useLayout.getState().showSection("server")}
        >
          Manage
        </Button>
      </CardHead>
      {router && capacity > 0 ? (
        <div className="px-3.5 pt-3 pb-1">
          <div
            role="img"
            aria-label={`${formatBytes(used)} of ${formatBytes(capacity)} GPU memory in use`}
            className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-rail"
          >
            {segments.map((segment, i) => (
              <span
                key={segment.id}
                className="h-2 bg-primary"
                style={{
                  width: `${segment.percent}%`,
                  opacity: i === 0 ? 1 : 0.55,
                }}
              />
            ))}
          </div>
          <div className="mt-1.5 flex text-muted-foreground text-xs tabular-nums">
            <span>{formatBytes(used)} used</span>
            <span className="ml-auto">
              {capMib > 0 ? "cap" : "of"} {formatBytes(capacity)}
              {capMib > 0 && gpuTotal ? ` of ${formatBytes(gpuTotal)}` : ""}
            </span>
          </div>
        </div>
      ) : null}
      <ul className="m-0 list-none p-0">
        {router
          ? active.map((entry) => {
              const local = scan.data?.models.find((m) => m.id === entry.id);
              const pending =
                action.isPending && action.variables?.id === entry.id;
              return (
                <li
                  key={entry.id}
                  className="flex items-center gap-2.5 border-t px-3.5 py-2 first:border-t-0"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium font-mono text-xs">
                      {local ? modelTitle(local) : entry.alias}
                    </span>
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {entry.state === "loading"
                        ? "Loading…"
                        : entry.gpuMemory !== null
                          ? `${formatBytes(entry.gpuMemory)} GPU`
                          : "Loaded"}
                    </span>
                  </span>
                  <Button
                    variant="outline"
                    className="h-[26px] px-2.5"
                    disabled={pending || entry.state === "loading"}
                    aria-label={`Unload ${local ? modelTitle(local) : entry.alias}`}
                    onClick={() =>
                      action.mutate({ id: entry.id, action: "unload" })
                    }
                  >
                    {pending ? "Unloading…" : "Unload"}
                  </Button>
                </li>
              );
            })
          : running && status.state === "running"
            ? [
                <li
                  key="single"
                  className="flex items-center gap-2.5 px-3.5 py-2.5"
                >
                  <span className="min-w-0 flex-1 truncate font-medium font-mono text-xs">
                    {servedLabel(status.model)}
                  </span>
                </li>,
              ]
            : null}
        {Array.from({ length: free }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholders
          <li key={i} className="flex border-t px-3.5 py-2 first:border-t-0">
            <span className="flex-1 rounded-md border border-line-strong border-dashed px-2.5 py-2 text-muted-foreground text-xs">
              Free slot. The next model an app asks for loads here.
            </span>
          </li>
        ))}
      </ul>
      {loaded === 0 ? (
        <p className="m-0 px-3.5 py-3.5 text-muted-foreground leading-normal">
          {!hasModels
            ? "Nothing to load yet."
            : status.state === "crashed"
              ? "Nothing is loaded because the server crashed."
              : "Nothing loaded. Start the server and the first request loads its model."}
        </p>
      ) : null}
    </Card>
  );
}
