import { HoldBar, HoldScale, HullChip, holdSize } from "@/components/hold";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/domain/bytes";
import { holdBoxes, holdNote, hullFor } from "@/domain/hold";
import { isRouter } from "@/domain/server";
import { useHold, useHullColours } from "@/queries/hold";
import { useModelAction } from "@/queries/server";
import { useSettings } from "@/queries/settings";
import { useLayout } from "@/state/layout";
import { useServer } from "@/state/server";
import { Card, CardHead } from "./card";

/**
 * The page's one picture: GPU memory (or RAM) to scale, with a container for
 * each loaded model and Unload where it stands.
 */
export function LoadedHold({ hasModels }: { hasModels: boolean }) {
  const hold = useHold();
  const colours = useHullColours();
  const status = useServer((s) => s.status);
  const settings = useSettings();
  const action = useModelAction();
  const { boxes, free, whole } = holdBoxes(hold);
  const narrow = boxes.filter((box) => box.narrow).map((box) => box.item);
  const maxLoaded = settings.data?.server.router.maxLoaded ?? 1;
  const loaded = hold.items.length;

  const summary = [
    hold.total !== null && hold.used !== null
      ? `${formatBytes(hold.used)} of ${formatBytes(hold.total)}`
      : null,
    isRouter(status) ? `${loaded} of ${maxLoaded} slots used` : null,
  ].filter(Boolean);

  const unloading = (id: string) =>
    action.isPending && action.variables?.id === id;

  return (
    <Card label="Loaded now" className="flex flex-col gap-3 p-4">
      <CardHead
        title={
          hold.kind === "gpu" ? "Loaded in GPU memory" : "Loaded in memory"
        }
        note={summary.join(", ")}
      >
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            useLayout.setState({ section: "server", serverTab: "overview" })
          }
        >
          Manage
        </Button>
      </CardHead>
      <div className="flex flex-col gap-1">
        <div className="relative">
          <HoldBar hold={hold} colours={colours} className="h-24">
            {(item, isNarrow) =>
              isNarrow ? null : (
                <div className="flex h-full flex-col px-3 py-2">
                  <span className="truncate font-medium">{item.name}</span>
                  <span className="truncate text-xs tabular-nums">
                    {holdSize(item)}
                  </span>
                  {item.canUnload ? (
                    <button
                      type="button"
                      aria-label={`Unload ${item.name}`}
                      disabled={item.loading || unloading(item.id)}
                      onClick={() =>
                        action.mutate({ id: item.id, action: "unload" })
                      }
                      className="mt-auto self-start rounded-sm bg-black/35 px-2 py-1 text-xs outline-none transition-colors hover:bg-black/55 focus-visible:ring-2 focus-visible:ring-white disabled:opacity-60"
                    >
                      {unloading(item.id) ? "Unloading…" : "Unload"}
                    </button>
                  ) : null}
                </div>
              )
            }
          </HoldBar>
          <HoldFree free={hold.free} share={free} />
        </div>
        {hold.total !== null ? (
          <div className="px-1">
            <HoldScale total={whole} />
          </div>
        ) : null}
      </div>
      {narrow.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {narrow.map((item) => (
            <li key={item.id} className="flex items-center gap-2 text-[13px]">
              <HullChip
                colour={colours.get(item.id) ?? hullFor(item.id)}
                filled={!item.asleep}
              />
              <span className="min-w-0 truncate">{item.name}</span>
              <span className="flex-1 text-muted-foreground tabular-nums">
                {holdSize(item)}
              </span>
              {item.canUnload ? (
                <Button
                  variant="outline"
                  size="xs"
                  aria-label={`Unload ${item.name}`}
                  disabled={item.loading || unloading(item.id)}
                  onClick={() =>
                    action.mutate({ id: item.id, action: "unload" })
                  }
                >
                  {unloading(item.id) ? "Unloading…" : "Unload"}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {action.error ? (
        <p role="alert" className="text-[13px] text-destructive">
          {action.error.message}
        </p>
      ) : null}
      <p className="text-[13px] text-muted-foreground">
        {holdNote({ status, hasModels, loaded, maxLoaded })}
      </p>
    </Card>
  );
}

/** "1.8 GB free" in the empty part of the bar, when there is room for it. */
function HoldFree({
  free,
  share,
}: {
  free: number | null;
  /** The part of the bar that is drawn empty. */
  share: number;
}) {
  if (free === null || share < 0.08) return null;
  return (
    <div
      aria-hidden="true"
      style={{ width: `${share * 100}%` }}
      className="pointer-events-none absolute inset-y-0 right-0 flex flex-col items-center justify-center text-muted-foreground text-xs"
    >
      <span className="whitespace-nowrap font-medium text-[13px] text-foreground tabular-nums">
        {formatBytes(free)}
      </span>
      free
    </div>
  );
}
