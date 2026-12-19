import { CompassIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { isActive } from "@/domain/downloads";
import {
  greeting,
  headerLine,
  type SummaryTone,
  summaryParts,
} from "@/domain/home";
import { activeModels, isRouter, requestTimings } from "@/domain/server";
import { endpointUrl } from "@/domain/settings";
import { AppShellPanel } from "@/features/shell/app-shell";
import { watchVisibility } from "@/lib/tauri/window";
import { useModelScan } from "@/queries/models";
import { useSettings } from "@/queries/settings";
import { useSystemSamples } from "@/queries/system";
import { useDownloads } from "@/state/downloads";
import { useLayout } from "@/state/layout";
import { useServer } from "@/state/server";
import { useSystem } from "@/state/system";
import { LoadedNow } from "./loaded-now";
import { RecentRequests } from "./recent-requests";
import {
  ServerHero,
  ServerHeroAction,
  ServerHeroAlert,
  ServerHeroBody,
  ServerHeroCard,
  ServerHeroEndpoint,
  ServerHeroNote,
  ServerHeroStats,
  ServerHeroTitle,
} from "./server-hero";
import { UsageTiles } from "./usage-tiles";

const TONE_CLASSES: Record<SummaryTone, string> = {
  success: "bg-success-soft text-success",
  danger: "bg-destructive-soft text-destructive",
  muted: "bg-accent text-muted-foreground",
  accent: "bg-accent-soft text-accent-text",
  warning: "bg-warning-soft text-warning",
};

export function HomeScreen() {
  // Stop sampling while the window sits hidden in the tray.
  const [visible, setVisible] = useState(true);
  useEffect(() => watchVisibility(setVisible), []);
  useSystemSamples(visible);
  const latest = useSystem((s) => s.history.at(-1) ?? null);
  // Parsing the log is the costly part; redo it only when lines arrive.
  const logs = useServer((s) => s.logs);
  const requests = useMemo(() => requestTimings(logs), [logs]);
  const scan = useModelScan();
  const hasModels = (scan.data?.models ?? []).some((m) => m.complete);
  const noModels = scan.isSuccess && !hasModels;
  const settings = useSettings();
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const downloads = useDownloads((s) => s.downloads);
  const now = new Date();
  const loaded =
    status.state !== "running"
      ? 0
      : isRouter(status)
        ? activeModels(routerModels).length
        : 1;
  const parts = summaryParts({
    status,
    loaded,
    downloading: downloads.filter((d) => isActive(d.state)).length,
  });
  const endpoint =
    status.state === "stopped"
      ? settings.data
        ? endpointUrl(settings.data.server)
        : null
      : endpointUrl(status.model);

  return (
    <AppShellPanel label="Home">
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-auto px-7 py-6">
        <header className="flex flex-col gap-[3px]">
          <h1 className="font-extrabold text-3xl tracking-tight">Home</h1>
          <p className="text-[13px] text-muted-foreground">
            {headerLine(now, latest)}
          </p>
        </header>

        <p className="flex flex-wrap items-center gap-1.5 rounded-xl border bg-pane px-4 py-3 font-medium text-[15px]">
          <span>{greeting(now.getHours())}, the server is</span>
          <Chip part={parts[0]} />
          <span>with</span>
          <Chip part={parts[1]} />
          <span>and</span>
          <Chip part={parts[2]} />
        </p>

        <ServerHero requests={requests}>
          <ServerHeroAlert />
          <ServerHeroCard>
            <ServerHeroBody>
              <ServerHeroEndpoint />
              <ServerHeroTitle />
              <ServerHeroNote />
            </ServerHeroBody>
            <ServerHeroStats />
            <ServerHeroAction />
          </ServerHeroCard>
        </ServerHero>

        {scan.isError ? (
          <div
            role="alert"
            className="flex items-center gap-3.5 rounded-[10px] border border-destructive bg-destructive-soft px-[18px] py-4"
          >
            <div className="flex flex-1 flex-col gap-0.5">
              <strong className="font-semibold">
                Dockyard cannot read the models folder
              </strong>
              <span className="text-muted-foreground">
                {scan.error.message}
              </span>
            </div>
            <Button
              variant="outline"
              className="h-[34px] rounded-md px-3.5"
              onClick={() => scan.refetch()}
            >
              Try again
            </Button>
            <Button
              className="h-[34px] rounded-md px-3.5"
              onClick={() => useLayout.getState().showSection("settings")}
            >
              Choose folder
            </Button>
          </div>
        ) : null}

        {noModels ? (
          <div className="flex items-center gap-3.5 rounded-[10px] border border-line-strong border-dashed px-[18px] py-4">
            <CompassIcon
              className="size-7 shrink-0 text-accent-text"
              strokeWidth={1.5}
            />
            <div className="flex flex-1 flex-col gap-[3px]">
              <strong className="font-semibold text-[15px]">
                Download your first model
              </strong>
              <span className="text-muted-foreground">
                Find a model in Discover, or point Dockyard at a folder that
                already has GGUF files.
              </span>
            </div>
            <Button
              variant="outline"
              className="h-[34px] rounded-md px-3.5"
              onClick={() => useLayout.getState().showSection("settings")}
            >
              Choose folder
            </Button>
            <Button
              className="h-[34px] rounded-md px-3.5"
              onClick={() => useLayout.getState().showSection("discover")}
            >
              Browse models
            </Button>
          </div>
        ) : null}

        <UsageTiles />

        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] gap-3">
          <LoadedNow hasModels={hasModels} />
          <RecentRequests requests={requests} endpoint={endpoint} />
        </div>
      </div>
    </AppShellPanel>
  );
}

function Chip({ part }: { part: { text: string; tone: SummaryTone } }) {
  return (
    <span
      className={`rounded-md px-2 py-[3px] font-medium text-[13px] ${TONE_CLASSES[part.tone]}`}
    >
      {part.text}
    </span>
  );
}
