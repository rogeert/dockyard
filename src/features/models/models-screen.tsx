import { FolderXIcon } from "lucide-react";
import {
  SplitView,
  SplitViewCentered,
  SplitViewInspector,
  SplitViewList,
  SplitViewListBody,
} from "@/components/split-view";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AppShellPanel, AppShellToolbar } from "@/features/shell/app-shell";
import { useModelScan } from "@/queries/models";
import { useSettings, useUpdateSettings } from "@/queries/settings";
import { useLayout } from "@/state/layout";
import {
  ModelLibrary,
  ModelLibraryDeleteDialog,
  ModelLibraryDetail,
  ModelLibraryEmpty,
  ModelLibraryList,
  ModelLibraryPartials,
  ModelLibraryToolbar,
} from "./model-library";

export function ModelsScreen() {
  const scan = useModelScan();
  const showSection = useLayout((s) => s.showSection);

  if (scan.isPending) return <ModelsLoading />;
  if (scan.isError) return <ModelsUnavailable message={scan.error.message} />;

  const empty =
    scan.data.models.length === 0 && scan.data.partials.length === 0;
  return (
    <ModelLibrary scan={scan.data}>
      <AppShellPanel label="Models">
        <ModelLibraryToolbar />
        {empty ? (
          <ModelLibraryEmpty onDiscover={() => showSection("discover")} />
        ) : (
          <SplitView>
            <ModelLibraryList>
              <ModelLibraryPartials />
            </ModelLibraryList>
            <ModelLibraryDetail />
          </SplitView>
        )}
      </AppShellPanel>
      <ModelLibraryDeleteDialog />
    </ModelLibrary>
  );
}

function ModelsLoading() {
  return (
    <AppShellPanel label="Models">
      <AppShellToolbar title="Models" note="Scanning…" />
      <SplitView>
        <SplitViewList label="Models" className="min-w-0 flex-1">
          <SplitViewListBody>
            <div aria-busy="true" className="flex flex-col gap-3 p-4">
              {["a", "b", "c", "d", "e"].map((key) => (
                <div key={key} className="flex flex-col gap-2">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              ))}
            </div>
          </SplitViewListBody>
        </SplitViewList>
        <SplitViewInspector label="Model details">
          <span className="sr-only" aria-live="polite">
            Scanning the models folder
          </span>
        </SplitViewInspector>
      </SplitView>
    </AppShellPanel>
  );
}

/** The folder is missing or unreadable: offer to create it or pick another. */
function ModelsUnavailable({ message }: { message: string }) {
  const settings = useSettings();
  const update = useUpdateSettings();
  const showSection = useLayout((s) => s.showSection);
  return (
    <AppShellPanel label="Models">
      <AppShellToolbar title="Models" />
      <SplitViewCentered
        icon={<FolderXIcon className="text-destructive" />}
        title="The models folder is not available"
        description={update.error?.message ?? message}
      >
        <Button
          variant="outline"
          className="h-7 rounded-md px-3"
          onClick={() => showSection("settings")}
        >
          Choose another folder
        </Button>
        {settings.data ? (
          <Button
            className="h-7 rounded-md px-3"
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
