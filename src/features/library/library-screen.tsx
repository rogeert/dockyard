import { FolderXIcon, PackageIcon } from "lucide-react";
import { SplitViewCentered } from "@/components/split-view";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AppShellInspector,
  AppShellPanel,
  AppShellToolbar,
} from "@/features/shell/app-shell";
import { useModelScan, useOpenModelsFolder } from "@/queries/models";
import { useSettings, useUpdateSettings } from "@/queries/settings";
import { useDownloads } from "@/state/downloads";
import { useLayout } from "@/state/layout";
import { Library, useLibrary } from "./library";
import { LibraryDeleteDialog } from "./library-delete-dialog";
import { LibraryGrid } from "./library-grid";
import { LibraryHeader } from "./library-header";
import { LibraryInspector } from "./library-inspector";
import { LibraryRequests } from "./library-requests";
import { LibrarySystem } from "./library-system";

export function LibraryScreen() {
  const scan = useModelScan();
  const downloading = useDownloads((s) =>
    s.downloads.some((d) => d.state.state !== "done"),
  );

  if (scan.isPending) return <LibraryLoading />;
  if (scan.isError) return <LibraryUnavailable message={scan.error.message} />;

  const empty =
    scan.data.models.length === 0 &&
    scan.data.partials.length === 0 &&
    !downloading;
  return (
    <Library scan={scan.data}>
      <AppShellPanel label="Library">
        <LibraryHeader />
        <div className="flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto px-5 pt-3 pb-6">
          {empty ? <LibraryEmpty /> : <LibraryGrid />}
          <div className="grid grid-cols-1 items-start gap-x-8 gap-y-6 px-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,362px)]">
            <LibraryRequests />
            <LibrarySystem />
          </div>
        </div>
      </AppShellPanel>
      <LibraryInspector />
      <LibraryDeleteDialog />
    </Library>
  );
}

function LibraryLoading() {
  return (
    <>
      <AppShellPanel label="Library">
        <AppShellToolbar title="Library" note="Scanning the models folder…" />
        <div
          aria-busy="true"
          className="grid grid-cols-[repeat(auto-fill,minmax(172px,1fr))] gap-x-4 gap-y-5 px-6 pt-3"
        >
          {["a", "b", "c", "d", "e"].map((key) => (
            <div key={key} className="flex flex-col gap-2">
              <Skeleton className="h-[150px] rounded-xl" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          ))}
        </div>
      </AppShellPanel>
      <AppShellInspector label="Selected model">
        <span className="sr-only" aria-live="polite">
          Scanning the models folder
        </span>
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-24 w-full" />
      </AppShellInspector>
    </>
  );
}

/** No models yet: the next step is Discover, or a folder that has some. */
function LibraryEmpty() {
  const { scan } = useLibrary();
  const open = useOpenModelsFolder();
  return (
    <div className="rounded-xl border border-line-strong border-dashed">
      <SplitViewCentered
        icon={<PackageIcon />}
        title="No models yet"
        description={
          <>
            Find one in Discover, or choose a folder that already has GGUF
            files. Files in{" "}
            <span className="font-mono text-xs">{scan.root}</span> show up here,
            including ones you copy in yourself.
          </>
        }
      >
        <Button
          variant="outline"
          onClick={() => useLayout.getState().showSection("settings")}
        >
          Change folder in Settings
        </Button>
        <Button variant="outline" onClick={() => open.mutate()}>
          Open folder
        </Button>
        <Button onClick={() => useLayout.getState().showSection("discover")}>
          Find models
        </Button>
      </SplitViewCentered>
    </div>
  );
}

/** The folder is missing or unreadable: offer to create it or pick another. */
function LibraryUnavailable({ message }: { message: string }) {
  const settings = useSettings();
  const update = useUpdateSettings();
  return (
    <AppShellPanel label="Library">
      <AppShellToolbar title="Library" />
      <SplitViewCentered
        icon={<FolderXIcon className="text-destructive" />}
        title="The models folder is not available"
        description={update.error?.message ?? message}
      >
        <Button
          variant="outline"
          onClick={() => useLayout.getState().showSection("settings")}
        >
          Choose another folder
        </Button>
        {settings.data ? (
          <Button
            onClick={() => {
              if (settings.data) update.mutate(settings.data);
            }}
            disabled={update.isPending}
          >
            Create this folder
          </Button>
        ) : null}
      </SplitViewCentered>
    </AppShellPanel>
  );
}
