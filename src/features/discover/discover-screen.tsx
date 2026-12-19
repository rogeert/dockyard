import { CompassIcon, SearchIcon } from "lucide-react";
import { useState } from "react";
import {
  SplitView,
  SplitViewDetail,
  SplitViewList,
  SplitViewListBody,
  SplitViewListHeader,
} from "@/components/split-view";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const SOURCES = ["recommended", "huggingface"] as const;
type Source = (typeof SOURCES)[number];

function isSource(value: unknown): value is Source {
  return SOURCES.some((source) => source === value);
}

export function DiscoverScreen() {
  const [source, setSource] = useState<Source>("recommended");

  return (
    <SplitView>
      <SplitViewList label="Discover">
        <SplitViewListHeader title="Discover">
          <ToggleGroup
            aria-label="Source"
            variant="outline"
            spacing={0}
            className="w-full"
            value={[source]}
            onValueChange={(values) => {
              const next = values[0];
              if (isSource(next)) setSource(next);
            }}
          >
            <ToggleGroupItem
              value="recommended"
              className="flex-1 aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
            >
              Recommended
            </ToggleGroupItem>
            <ToggleGroupItem
              value="huggingface"
              className="flex-1 aria-pressed:bg-accent-soft aria-pressed:text-accent-text"
            >
              Hugging Face
            </ToggleGroupItem>
          </ToggleGroup>
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder={
                source === "recommended"
                  ? "Filter recommended models"
                  : "Search Hugging Face"
              }
              aria-label="Search models"
              className="bg-background pl-8"
              disabled
            />
          </div>
        </SplitViewListHeader>
        <SplitViewListBody>
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CompassIcon />
              </EmptyMedia>
              <EmptyTitle>Nothing to show yet</EmptyTitle>
              <EmptyDescription>
                {source === "recommended"
                  ? "Hand-picked models with verified checksums will be listed here."
                  : "GGUF repositories from Hugging Face will be searchable here."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </SplitViewListBody>
      </SplitViewList>
      <SplitViewDetail>
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Nothing selected</EmptyTitle>
            <EmptyDescription>
              Pick a model to compare its sizes and see whether it fits your
              GPU.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </SplitViewDetail>
    </SplitView>
  );
}
