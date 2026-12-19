import { PackageIcon, SearchIcon } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { useSettings } from "@/queries/settings";
import { useLayout } from "@/state/layout";

export function ModelsScreen() {
  const settings = useSettings();
  const showSection = useLayout((s) => s.showSection);
  const folder = settings.data?.modelsDir;

  return (
    <SplitView>
      <SplitViewList label="Models">
        <SplitViewListHeader title="Models" count="0 models">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Filter models"
              aria-label="Filter models"
              className="bg-background pl-8"
              disabled
            />
          </div>
        </SplitViewListHeader>
        <SplitViewListBody>
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <PackageIcon />
              </EmptyMedia>
              <EmptyTitle>No models yet</EmptyTitle>
              <EmptyDescription>
                {folder ? (
                  <>
                    Models in{" "}
                    <span className="font-mono text-xs">{folder}</span> show up
                    here.
                  </>
                ) : (
                  "Models in your models folder show up here."
                )}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button onClick={() => showSection("discover")}>
                Discover models
              </Button>
            </EmptyContent>
          </Empty>
        </SplitViewListBody>
      </SplitViewList>
      <SplitViewDetail>
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Nothing selected</EmptyTitle>
            <EmptyDescription>
              Pick a model to see its files, checksums and how the server runs
              it.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </SplitViewDetail>
    </SplitView>
  );
}
