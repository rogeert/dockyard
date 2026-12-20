import { CheckIcon, Trash2Icon, XCircleIcon } from "lucide-react";
import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useRef,
  useState,
} from "react";
import { useServeMode } from "@/components/server-controls";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatBytes } from "@/domain/bytes";
import {
  cleanupCandidates,
  formatLastUsed,
  type LocalModel,
  modelTitle,
  totalSize,
} from "@/domain/models";
import { useDeleteModel } from "@/queries/models";

export const CLEANUP_DAYS = 30;

type Outcome = { kind: "done" } | { kind: "failed"; message: string };

type Rows = { rows: LocalModel[]; unused: number };

type CleanupContextValue = {
  open: boolean;
  setOpen: (open: boolean) => void;
  rows: LocalModel[];
  /** How many rows (from the top) are unused candidates. */
  unused: number;
  ticked: ReadonlySet<string>;
  toggle: (id: string) => void;
  outcomes: ReadonlyMap<string, Outcome>;
  current: string | null;
  loadedIds: ReadonlySet<string>;
  now: number;
  running: boolean;
  /** Single mode refuses to delete the loaded model, so it cannot be ticked. */
  blocked: (id: string) => boolean;
  stopAfterThis: () => void;
  stopping: boolean;
  /** Bytes the ticked models would free. */
  freed: number;
  run: () => void;
};

const CleanupContext = createContext<CleanupContextValue | null>(null);

function useCleanup(): CleanupContextValue {
  const context = use(CleanupContext);
  if (!context) {
    throw new Error("ModelCleanup parts must be inside <ModelCleanup>.");
  }
  return context;
}

function arrange(
  models: readonly LocalModel[],
  now: number,
  loadedIds: ReadonlySet<string>,
): Rows {
  const { models: picked } = cleanupCandidates(
    models,
    now,
    CLEANUP_DAYS,
    loadedIds,
  );
  const ids = new Set(picked.map((m) => m.id));
  const rest = models
    .filter((m) => !ids.has(m.id))
    .sort((a, b) => b.size - a.size);
  return { rows: [...picked, ...rest], unused: picked.length };
}

/**
 * The Free up space dialog. The list is a snapshot taken when it opens, so
 * rows stay on screen (marked deleted) while the folder rescans underneath.
 */
export function ModelCleanup({
  models,
  loadedIds,
  children,
}: {
  models: readonly LocalModel[];
  loadedIds: ReadonlySet<string>;
  children: ReactNode;
}) {
  const [open, setOpenState] = useState(false);
  const [snapshot, setSnapshot] = useState<Rows & { now: number }>({
    rows: [],
    unused: 0,
    now: 0,
  });
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [outcomes, setOutcomes] = useState<ReadonlyMap<string, Outcome>>(
    new Map(),
  );
  const [current, setCurrent] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const cancel = useRef(false);
  const mounted = useRef(true);
  const deleteModel = useDeleteModel();
  const router = useServeMode() === "router";

  // The loop outlives renders, so unmounting has to stop it.
  useEffect(
    () => () => {
      cancel.current = true;
      mounted.current = false;
    },
    [],
  );

  const setOpen = (next: boolean) => {
    if (running) return;
    if (next) {
      const now = Date.now();
      const arranged = arrange(models, now, loadedIds);
      const skip = (m: LocalModel) => !router && loadedIds.has(m.id);
      setSnapshot({ ...arranged, now });
      setTicked(
        new Set(
          arranged.rows
            .slice(0, arranged.unused)
            .filter((m) => !skip(m))
            .map((m) => m.id),
        ),
      );
      setOutcomes(new Map());
      setStopping(false);
    }
    setOpenState(next);
  };

  const live = snapshot.rows.filter((m) => outcomes.get(m.id)?.kind !== "done");
  const freed = totalSize(live.filter((m) => ticked.has(m.id)));

  const run = async () => {
    cancel.current = false;
    setStopping(false);
    setRunning(true);
    const next = new Map(outcomes);
    for (const model of snapshot.rows) {
      if (!ticked.has(model.id) || next.get(model.id)?.kind === "done")
        continue;
      if (cancel.current) break;
      setCurrent(model.id);
      try {
        await deleteModel.mutateAsync(model);
        next.set(model.id, { kind: "done" });
        setTicked((t) => {
          const copy = new Set(t);
          copy.delete(model.id);
          return copy;
        });
      } catch (error) {
        next.set(model.id, {
          kind: "failed",
          message: error instanceof Error ? error.message : String(error),
        });
      }
      if (cancel.current) break;
      setOutcomes(new Map(next));
    }
    if (cancel.current && !mounted.current) return;
    setOutcomes(new Map(next));
    setCurrent(null);
    setRunning(false);
    setStopping(false);
  };

  return (
    <CleanupContext
      value={{
        open,
        setOpen,
        rows: snapshot.rows,
        unused: snapshot.unused,
        ticked,
        toggle: (id) =>
          setTicked((t) => {
            const copy = new Set(t);
            if (copy.has(id)) copy.delete(id);
            else copy.add(id);
            return copy;
          }),
        outcomes,
        current,
        loadedIds,
        now: snapshot.now,
        running,
        blocked: (id) => !router && loadedIds.has(id),
        stopAfterThis: () => {
          cancel.current = true;
          setStopping(true);
        },
        stopping,
        freed,
        run,
      }}
    >
      {children}
    </CleanupContext>
  );
}

/** The button that opens the dialog; put it wherever the page needs it. */
export function ModelCleanupTrigger() {
  const { setOpen } = useCleanup();
  return (
    <Button
      variant="outline"
      size="sm"
      className="h-7 flex-1 justify-start text-xs"
      onClick={() => setOpen(true)}
    >
      <Trash2Icon />
      Free up space
    </Button>
  );
}

export function ModelCleanupDialog({ children }: { children: ReactNode }) {
  const { open, setOpen } = useCleanup();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[80vh] flex-col gap-0 p-0 sm:max-w-xl">
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function ModelCleanupHeader() {
  const { unused } = useCleanup();
  return (
    <DialogHeader className="px-5 pt-5 pb-3">
      <DialogTitle className="font-extrabold text-lg tracking-tight">
        Free up space
      </DialogTitle>
      <DialogDescription>
        {unused > 0
          ? `Models not used for ${CLEANUP_DAYS} days are ticked. Nothing is deleted until you confirm.`
          : `Nothing unused for ${CLEANUP_DAYS} days. You can still pick models to delete.`}
      </DialogDescription>
    </DialogHeader>
  );
}

export function ModelCleanupList() {
  const {
    rows,
    ticked,
    toggle,
    outcomes,
    current,
    loadedIds,
    now,
    running,
    unused,
    blocked,
  } = useCleanup();
  if (rows.length === 0) {
    return (
      <p className="px-5 py-6 text-center text-muted-foreground text-sm">
        There are no models to delete.
      </p>
    );
  }
  return (
    <ul
      aria-label="Models to delete"
      className="min-h-0 flex-1 overflow-auto border-y px-2 py-1.5"
    >
      {rows.map((model, index) => {
        const outcome = outcomes.get(model.id);
        const done = outcome?.kind === "done";
        const title = modelTitle(model);
        return (
          <li key={model.id}>
            {index === unused && unused > 0 ? (
              <p className="px-3 pt-3 pb-1 font-semibold text-muted-foreground text-xs">
                Used recently
              </p>
            ) : null}
            <label
              htmlFor={`cleanup-${model.id}`}
              className={`flex items-center gap-3 rounded-md px-3 py-2 [contain-intrinsic-size:auto_44px] [content-visibility:auto] hover:bg-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${done ? "opacity-60" : "cursor-pointer"}`}
            >
              <Checkbox
                id={`cleanup-${model.id}`}
                checked={ticked.has(model.id)}
                disabled={running || done || blocked(model.id)}
                onCheckedChange={() => toggle(model.id)}
                aria-label={`Delete ${title}`}
              />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate font-semibold">{title}</span>
                <span className="truncate text-muted-foreground text-xs">
                  {current === model.id
                    ? "Deleting…"
                    : done
                      ? "Deleted"
                      : `Last used: ${formatLastUsed(model.lastUsed, now)}`}
                  {loadedIds.has(model.id) && !done
                    ? blocked(model.id)
                      ? ". Loaded now. Stop the server to delete it."
                      : ". Loaded now, unloaded first"
                    : ""}
                </span>
                {outcome?.kind === "failed" ? (
                  <span
                    role="alert"
                    className="flex items-start gap-1 text-destructive text-xs"
                  >
                    <XCircleIcon className="mt-px size-3.5 shrink-0" />
                    {outcome.message}
                  </span>
                ) : null}
              </span>
              {done ? (
                <CheckIcon className="size-4 text-success" />
              ) : (
                <span className="font-semibold tabular-nums">
                  {formatBytes(model.size)}
                </span>
              )}
            </label>
          </li>
        );
      })}
    </ul>
  );
}

export function ModelCleanupFooter() {
  const { ticked, freed, running, run, outcomes, stopAfterThis, stopping } =
    useCleanup();
  const count = ticked.size;
  const deleted = [...outcomes.values()].filter((o) => o.kind === "done");
  return (
    <DialogFooter className="mx-0 mb-0 items-center gap-2.5 px-5 py-3.5 sm:justify-end">
      <p
        aria-live="polite"
        className="min-w-0 flex-1 text-left text-sm sm:order-first"
      >
        {running
          ? "Deleting…"
          : deleted.length > 0 && count === 0
            ? `Deleted ${deleted.length} ${deleted.length === 1 ? "model" : "models"}.`
            : count === 0
              ? "Nothing ticked."
              : `Frees ${formatBytes(freed)}. Files are deleted, not moved to the trash.`}
      </p>
      {running ? (
        <Button variant="outline" disabled={stopping} onClick={stopAfterThis}>
          {stopping ? "Stopping…" : "Stop after this one"}
        </Button>
      ) : (
        <DialogClose render={<Button variant="outline" />}>
          {deleted.length > 0 ? "Close" : "Cancel"}
        </DialogClose>
      )}
      <Button
        variant="destructive"
        disabled={count === 0 || running}
        onClick={run}
      >
        {running
          ? "Deleting…"
          : `Delete ${count} ${count === 1 ? "model" : "models"}`}
      </Button>
    </DialogFooter>
  );
}
