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
import { Card, CardHead } from "./card";

/** What is in memory now, with free slots drawn as dashed rows. */
export function LoadedNow({ hasModels }: { hasModels: boolean }) {
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const settings = useSettings();
  const scan = useModelScan();
  const action = useModelAction();
  const router = settings.data?.server.mode === "router";
  const maxLoaded = settings.data?.server.router.maxLoaded ?? 1;
  const running = status.state === "running";
  const active = running && isRouter(status) ? activeModels(routerModels) : [];
  const loaded = router ? active.length : running ? 1 : 0;
  const free = router ? freeSlots(running, active.length, maxLoaded) : 0;

  return (
    <Card label="Loaded now">
      <CardHead
        title="Loaded now"
        note={slotsLabel(
          router ? "router" : "single",
          running,
          loaded,
          maxLoaded,
        )}
      >
        <Button
          variant="outline"
          className="h-7 rounded-md px-2.5 text-xs"
          onClick={() => useLayout.getState().showSection("server")}
        >
          Manage
        </Button>
      </CardHead>
      <ul className="m-0 list-none p-0">
        {router
          ? active.map((entry) => {
              const local = scan.data?.models.find((m) => m.id === entry.id);
              const pending =
                action.isPending && action.variables?.id === entry.id;
              return (
                <li
                  key={entry.id}
                  className="flex items-center gap-2.5 border-t px-3.5 py-2"
                >
                  <span
                    aria-hidden="true"
                    className={`size-2 shrink-0 rounded-full ${entry.state === "loading" ? "bg-warning" : "bg-primary"}`}
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-px">
                    <span className="truncate font-semibold">
                      {local ? modelTitle(local) : entry.alias}
                    </span>
                    <span className="truncate font-mono text-[11px] text-muted-foreground">
                      {entry.alias}
                    </span>
                  </span>
                  <span className="whitespace-nowrap text-right text-muted-foreground text-xs tabular-nums">
                    {entry.state === "loading"
                      ? "Loading…"
                      : entry.gpuMemory !== null
                        ? `${formatBytes(entry.gpuMemory)} GPU`
                        : ""}
                  </span>
                  <Button
                    variant="outline"
                    className="h-7 rounded-md px-2.5 text-xs"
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
                  className="flex items-center gap-2.5 border-t px-3.5 py-2"
                >
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-full bg-primary"
                  />
                  <span className="min-w-0 flex-1 truncate font-semibold">
                    {servedLabel(status.model)}
                  </span>
                </li>,
              ]
            : null}
        {Array.from({ length: free }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholders
          <li key={i} className="flex border-t px-3.5 py-2">
            <span className="flex-1 rounded-md border border-line-strong border-dashed px-2.5 py-[9px] text-muted-foreground text-xs">
              Free slot. The next model an app asks for loads here.
            </span>
          </li>
        ))}
      </ul>
      {loaded === 0 ? (
        <p className="m-0 px-3.5 pt-1 pb-4 text-muted-foreground leading-normal">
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
