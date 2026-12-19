import {
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useMemo,
  useRef,
  useState,
} from "react";
import { useServeMode } from "@/components/server-controls";
import {
  apiNames,
  type PlayPlan,
  pickSelected,
  playPlan,
} from "@/domain/library";
import { isHeld, type ModelStatus, modelStatus } from "@/domain/model-status";
import {
  arrangeModels,
  type LocalModel,
  type ModelSort,
  type PartialFile,
  type ScanResult,
} from "@/domain/models";
import {
  useModelAction,
  useStartRouter,
  useStartServer,
  useStopServer,
} from "@/queries/server";
import { useLayout } from "@/state/layout";
import { useServer } from "@/state/server";

export const FILTERS = ["all", "loaded"] as const;
export type LibraryFilter = (typeof FILTERS)[number];

export type DeleteTarget =
  | { kind: "model"; model: LocalModel }
  | { kind: "partial"; partial: PartialFile };

type LibraryContextValue = {
  scan: ScanResult;
  visible: LocalModel[];
  selected: LocalModel | null;
  select: (id: string) => void;
  query: string;
  setQuery: (query: string) => void;
  sort: ModelSort;
  setSort: (sort: ModelSort) => void;
  filter: LibraryFilter;
  setFilter: (filter: LibraryFilter) => void;
  statusOf: (model: LocalModel) => ModelStatus;
  /** The name apps send to use a model. */
  aliasOf: (model: LocalModel) => string;
  /** What the round button of a model does now. */
  planFor: (model: LocalModel) => PlayPlan;
  run: (model: LocalModel, plan: PlayPlan) => void;
  /** Starts the server with only this model, whatever the mode. */
  serveOnly: (model: LocalModel) => void;
  /** The last Start, Stop, Load or Unload failure, in plain words. */
  error: string | null;
  pending: DeleteTarget | null;
  askDelete: (target: DeleteTarget) => void;
  closeDelete: () => void;
  notice: string | null;
  setNotice: (notice: string | null) => void;
  /** Where focus goes after a dialog closes, since its trigger may be gone. */
  gridRef: RefObject<HTMLDivElement | null>;
  searchRef: RefObject<HTMLInputElement | null>;
};

const LibraryContext = createContext<LibraryContextValue | null>(null);

export function useLibrary(): LibraryContextValue {
  const context = use(LibraryContext);
  if (!context) throw new Error("Library parts must be inside <Library>.");
  return context;
}

/**
 * Owns what the Library page shares: the filtered models, the picked model,
 * what each play button does, and the pending delete. The caller arranges
 * the header, grid, inspector and dialog inside it.
 */
export function Library({
  scan,
  children,
}: {
  scan: ScanResult;
  children: ReactNode;
}) {
  const layoutModelId = useLayout((s) => s.modelId);
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const binaryAvailable = useServer((s) => s.binaryAvailable);
  const mode = useServeMode();
  const startServer = useStartServer();
  const startRouter = useStartRouter();
  const stopServer = useStopServer();
  const modelAction = useModelAction();

  const [selectedId, setSelectedId] = useState<string | null>(layoutModelId);
  const [seenLayoutId, setSeenLayoutId] = useState(layoutModelId);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<ModelSort>("name");
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [pending, setPending] = useState<DeleteTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Another screen asked to open a model here (showModel).
  if (layoutModelId !== seenLayoutId) {
    setSeenLayoutId(layoutModelId);
    if (layoutModelId) {
      setSelectedId(layoutModelId);
      setFilter("all");
      setQuery("");
    }
  }

  const statusOf = (model: LocalModel) =>
    modelStatus(model, status, routerModels);
  const arranged = arrangeModels(scan.models, query, sort);
  const visible =
    filter === "loaded"
      ? arranged.filter((model) => isHeld(statusOf(model)))
      : arranged;
  const selected = pickSelected(visible, selectedId, (model) =>
    isHeld(statusOf(model)),
  );

  const aliases = useMemo(() => apiNames(scan.models), [scan.models]);
  const routed = useMemo(
    () => new Map(routerModels.map((m) => [m.id, m.alias])),
    [routerModels],
  );
  const aliasOf = (model: LocalModel) =>
    routed.get(model.id) ?? aliases.get(model.id) ?? model.stem;
  const installed = scan.models.filter((m) => m.complete).length;
  const planFor = (model: LocalModel): PlayPlan =>
    playPlan({
      model,
      state: statusOf(model),
      status,
      routerModels,
      mode,
      binaryAvailable,
      installed,
      modelPending:
        modelAction.isPending && modelAction.variables?.id === model.id,
    });

  const run = (model: LocalModel, plan: PlayPlan) => {
    if (plan.kind === "busy" || plan.kind === "blocked") return;
    switch (plan.command) {
      case "start-single":
        startServer.mutate(model.id);
        return;
      case "start-router":
        startRouter.mutate();
        return;
      case "stop-server":
        stopServer.mutate();
        return;
      case "load":
        modelAction.mutate({ id: model.id, action: "load" });
        return;
      case "unload":
        modelAction.mutate({ id: model.id, action: "unload" });
        return;
    }
  };

  const error =
    (
      startServer.error ??
      startRouter.error ??
      stopServer.error ??
      modelAction.error
    )?.message ?? null;

  return (
    <LibraryContext
      value={{
        scan,
        visible,
        selected,
        select: setSelectedId,
        query,
        setQuery,
        sort,
        setSort,
        filter,
        setFilter,
        statusOf,
        aliasOf,
        planFor,
        run,
        serveOnly: (model) => startServer.mutate(model.id),
        error,
        pending,
        askDelete: setPending,
        closeDelete: () => setPending(null),
        notice,
        setNotice,
        gridRef,
        searchRef,
      }}
    >
      {children}
    </LibraryContext>
  );
}
