import type { KeyboardEvent } from "react";
import { partialIsListed } from "@/domain/library";
import { isHeld } from "@/domain/model-status";
import { isMac } from "@/lib/platform";
import { useDownloadAction, useResumePartial } from "@/queries/downloads";
import { useDownloads } from "@/state/downloads";
import { useLibrary } from "./library";
import { DownloadTile, ModelTile, PartialTile } from "./library-tiles";

/** How many tiles sit in one row, read from the laid-out grid. */
function columnsOf(grid: HTMLElement): number {
  const tracks = getComputedStyle(grid).gridTemplateColumns.split(" ");
  return Math.max(1, tracks.length);
}

/**
 * The models as tiles, then downloads in progress and partial files. Arrow
 * keys move the pick, and only the picked tile is a tab stop, so a library of
 * hundreds does not take hundreds of Tab presses.
 */
export function LibraryGrid() {
  const {
    scan,
    visible,
    selected,
    select,
    query,
    filter,
    statusOf,
    planFor,
    run,
    aliasOf,
    error,
    notice,
    askDelete,
    gridRef,
  } = useLibrary();
  const downloads = useDownloads((s) => s.downloads);
  const act = useDownloadAction();
  const resume = useResumePartial();

  const shownDownloads = downloads.filter((d) => d.state.state !== "done");
  const partials = scan.partials.filter((p) => !partialIsListed(p, downloads));
  const filtering = query !== "" || filter === "loaded";

  const move = (index: number) => {
    const next = visible[Math.max(0, Math.min(visible.length - 1, index))];
    if (!next) return;
    select(next.id);
    const tile = gridRef.current?.querySelector<HTMLElement>(
      `[data-model-id="${CSS.escape(next.id)}"] button`,
    );
    tile?.focus();
    tile?.scrollIntoView({ block: "nearest" });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Keys typed in a tile's own play button are its business: only the
    // tile itself (its first button) moves the selection or deletes.
    if (!(event.target instanceof HTMLElement)) return;
    const tile = event.target.closest("[data-model-id]");
    if (!tile || tile.querySelector("button") !== event.target) return;
    const at = selected ? visible.indexOf(selected) : -1;
    const columns = columnsOf(event.currentTarget);
    if (event.key === "ArrowRight") move(at + 1);
    else if (event.key === "ArrowLeft") move(at - 1);
    else if (event.key === "ArrowDown") move(at + columns);
    else if (event.key === "ArrowUp") move(at - columns);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(visible.length - 1);
    else if (
      selected &&
      (event.key === "Delete" || (isMac && event.key === "Backspace"))
    ) {
      askDelete({ kind: "model", model: selected });
    } else return;
    event.preventDefault();
  };

  return (
    <section aria-label="Models" className="flex flex-col gap-2">
      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive bg-destructive-soft px-3 py-2 text-destructive"
        >
          {error}
        </p>
      ) : null}
      <p aria-live="polite" className="text-success empty:hidden">
        {notice}
      </p>
      {resume.error ? (
        <p role="alert" className="text-destructive">
          {resume.error.message}
        </p>
      ) : null}
      {visible.length === 0 && scan.models.length > 0 ? (
        <p className="py-6 text-muted-foreground">
          {query
            ? `No models match “${query}”.`
            : "No model is loaded. Press play on a model to load it."}
        </p>
      ) : null}
      {/* biome-ignore lint/a11y/useSemanticElements: a grid of buttons, not a form fieldset */}
      <div
        ref={gridRef}
        role="group"
        aria-label="Models"
        onKeyDown={onKeyDown}
        className="grid grid-cols-[repeat(auto-fill,minmax(172px,1fr))] gap-x-3 gap-y-2"
      >
        {visible.map((model) => {
          const state = statusOf(model);
          const plan = planFor(model);
          return (
            <ModelTile
              key={model.id}
              model={model}
              state={state}
              plan={plan}
              alias={aliasOf(model)}
              selected={model.id === selected?.id}
              held={isHeld(state)}
              onSelect={() => select(model.id)}
              onRun={() => run(model, plan)}
            />
          );
        })}
        {filtering
          ? null
          : shownDownloads.map((download) => (
              <DownloadTile
                key={download.id}
                download={download}
                onAction={(action) => act.mutate({ id: download.id, action })}
              />
            ))}
        {filtering
          ? null
          : partials.map((partial) => (
              <PartialTile
                key={partial.path}
                partial={partial}
                resuming={resume.isPending}
                onResume={() => resume.mutate(partial.path)}
                onDiscard={() => askDelete({ kind: "partial", partial })}
              />
            ))}
      </div>
    </section>
  );
}
