import { CompassIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { hardwareLine } from "@/domain/home";
import { endpointUrl } from "@/domain/settings";
import { AppShellPanel } from "@/features/shell/app-shell";
import { useModelScan } from "@/queries/models";
import { useSettings } from "@/queries/settings";
import { useLayout } from "@/state/layout";
import { useRequestTimings } from "@/state/requests";
import { useServer } from "@/state/server";
import { useSystem } from "@/state/system";
import { LoadedHold } from "./loaded-hold";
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
import { UsageCard } from "./usage-card";

export function HomeScreen() {
  const latest = useSystem((s) => s.history.at(-1) ?? null);
  // Parsing the log is the costly part; redo it only when lines arrive.
  const { requests, servedName } = useRequestTimings();
  const scan = useModelScan();
  const hasModels = (scan.data?.models ?? []).some((m) => m.complete);
  const noModels = scan.isSuccess && !hasModels;
  const settings = useSettings();
  const status = useServer((s) => s.status);
  const endpoint =
    status.state === "stopped"
      ? settings.data
        ? endpointUrl(settings.data.server)
        : null
      : endpointUrl(status.model);

  return (
    <AppShellPanel label="Home">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-6">
        <header className="flex flex-col gap-1">
          <h1 className="font-semibold text-2xl">Home</h1>
          <p className="text-[13px] text-muted-foreground">
            {hardwareLine(latest)}
          </p>
        </header>

        <ServerHero requests={requests}>
          <ServerHeroAlert />
          <ServerHeroCard>
            <ServerHeroBody>
              <ServerHeroTitle />
              <ServerHeroNote />
              <ServerHeroEndpoint />
            </ServerHeroBody>
            <ServerHeroStats />
            <ServerHeroAction />
          </ServerHeroCard>
        </ServerHero>

        {scan.isError ? (
          <div
            role="alert"
            className="flex items-center gap-4 rounded-xl border bg-destructive-soft px-4 py-4"
          >
            <div className="flex flex-1 flex-col gap-0.5">
              <strong className="font-medium">
                Dockyard cannot read the models folder
              </strong>
              <span className="text-muted-foreground">
                {scan.error.message}
              </span>
            </div>
            <Button variant="outline" onClick={() => scan.refetch()}>
              Try again
            </Button>
            <Button
              onClick={() => useLayout.getState().showSection("settings")}
            >
              Choose folder
            </Button>
          </div>
        ) : null}

        {noModels ? (
          <div className="flex items-center gap-4 rounded-xl border border-line-strong border-dashed px-4 py-4">
            <CompassIcon
              aria-hidden="true"
              className="size-5 shrink-0 text-muted-foreground"
            />
            <div className="flex flex-1 flex-col gap-1">
              <strong className="font-medium text-sm">
                Download your first model
              </strong>
              <span className="text-muted-foreground">
                Find a model in Discover, or point Dockyard at a folder that
                already has GGUF files.
              </span>
            </div>
            <Button
              variant="outline"
              onClick={() => useLayout.getState().showSection("settings")}
            >
              Choose folder
            </Button>
            <Button
              onClick={() => useLayout.getState().showSection("discover")}
            >
              Browse models
            </Button>
          </div>
        ) : null}

        <LoadedHold hasModels={hasModels} />
        <UsageCard />
        <RecentRequests
          requests={requests}
          servedName={servedName}
          endpoint={endpoint}
        />
      </div>
    </AppShellPanel>
  );
}
