import { FolderXIcon } from "lucide-react";
import {
  SplitView,
  SplitViewDetail,
  SplitViewList,
  SplitViewListBody,
  SplitViewListHeader,
} from "@/components/split-view";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useModelScan, useModelsWatcher } from "@/queries/models";
import { useSettings, useUpdateSettings } from "@/queries/settings";
import { useLayout } from "@/state/layout";
import {
  ModelLibrary,
  ModelLibraryDeleteDialog,
  ModelLibraryDetail,
  ModelLibraryEmpty,
  ModelLibraryList,
  ModelLibraryPartials,
} from "./model-library";

export function ModelsScreen() {
  useModelsWatcher();
  const scan = useModelScan();
  const showSection = useLayout((s) => s.showSection);

  if (scan.isPending) return <ModelsLoading />;
  if (scan.isError) return <ModelsUnavailable message={scan.error.message} />;

  const empty =
    scan.data.models.length === 0 && scan.data.partials.length === 0;
  return (
    <ModelLibrary scan={scan.data}>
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
      <ModelLibraryDeleteDialog />
    </ModelLibrary>
  );
}

function ModelsLoading() {
  return (
    <SplitView>
      <SplitViewList label="Models">
        <SplitViewListHeader title="Models" count="Scanning…" />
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
      <SplitViewDetail>
        <span className="sr-only" aria-live="polite">
          Scanning the models folder
        </span>
      </SplitViewDetail>
    </SplitView>
  );
}

/** The folder is missing or unreadable: offer to create it or pick another. */
function ModelsUnavailable({ message }: { message: string }) {
  const settings = useSettings();
  const update = useUpdateSettings();
  const showSection = useLayout((s) => s.showSection);
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FolderXIcon />
        </EmptyMedia>
        <EmptyTitle>The models folder is not available</EmptyTitle>
        <EmptyDescription>{update.error?.message ?? message}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex gap-2">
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
          <Button variant="outline" onClick={() => showSection("settings")}>
            Choose another folder
          </Button>
        </div>
      </EmptyContent>
    </Empty>
  );
}
