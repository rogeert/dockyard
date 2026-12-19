import { CheckIcon, CompassIcon, CopyIcon, DownloadIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Shortcut } from "@/components/shortcut";
import { Button } from "@/components/ui/button";
import { headerLine } from "@/domain/home";
import { requestTimings } from "@/domain/server";
import { endpointUrl } from "@/domain/settings";
import { SHORTCUTS } from "@/domain/shortcuts";
import { AppShellPanel, AppShellToolbar } from "@/features/shell/app-shell";
import { watchVisibility } from "@/lib/tauri/window";
import { useModelScan } from "@/queries/models";
import { useSettings } from "@/queries/settings";
import { useSystemSamples } from "@/queries/system";
import { useLayout } from "@/state/layout";
import { useServer } from "@/state/server";
import { useSystem } from "@/state/system";
import { HomeDownloads } from "./home-downloads";
import { LoadedNow } from "./loaded-now";
import { RecentRequests } from "./recent-requests";
import {
  ServerHero,
  ServerHeroAlert,
  ServerHeroCard,
  ServerHeroEndpoint,
  ServerHeroMode,
  ServerHeroNote,
  ServerHeroStats,
  ServerHeroStatus,
} from "./server-hero";
import { UsageTiles } from "./usage-tiles";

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
  const endpoint =
    status.state === "stopped"
      ? settings.data
        ? endpointUrl(settings.data.server)
        : null
      : endpointUrl(status.model);

  return (
    <AppShellPanel label="Home">
      <AppShellToolbar title="Home" note={headerLine(new Date(), latest)}>
        <CopyEndpoint endpoint={endpoint} />
        <Button
          variant="outline"
          className="h-7 px-2.5"
          onClick={() => useLayout.getState().showSection("discover")}
        >
          <DownloadIcon />
          Get models
          <Shortcut keys={SHORTCUTS.discover} />
        </Button>
      </AppShellToolbar>
      <div className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-auto px-5 py-[18px]">
        <ServerHero requests={requests}>
          <ServerHeroAlert />
          <ServerHeroCard>
            <ServerHeroStatus />
            <ServerHeroMode />
            <ServerHeroEndpoint />
            <ServerHeroStats />
          </ServerHeroCard>
          <ServerHeroNote />
        </ServerHero>

        {scan.isError ? (
          <div
            role="alert"
            className="flex items-center gap-3 rounded-lg border border-destructive bg-destructive-soft px-3.5 py-3"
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
              className="h-7 px-2.5"
              onClick={() => scan.refetch()}
            >
              Try again
            </Button>
            <Button
              className="h-7 px-2.5"
              onClick={() => useLayout.getState().showSection("settings")}
            >
              Choose folder
            </Button>
          </div>
        ) : null}

        {noModels ? (
          <div className="flex items-center gap-3.5 rounded-lg border border-line-strong border-dashed px-4 py-3.5">
            <CompassIcon
              className="size-6 shrink-0 text-accent-text"
              strokeWidth={1.5}
            />
            <div className="flex flex-1 flex-col gap-0.5">
              <strong className="font-semibold text-sm">
                Download your first model
              </strong>
              <span className="text-muted-foreground">
                Find a model in Discover, or point Dockyard at a folder that
                already has GGUF files.
              </span>
            </div>
            <Button
              variant="outline"
              className="h-7 px-2.5"
              onClick={() => useLayout.getState().showSection("settings")}
            >
              Choose folder
            </Button>
            <Button
              className="h-7 px-2.5"
              onClick={() => useLayout.getState().showSection("discover")}
            >
              Browse models
            </Button>
          </div>
        ) : null}

        <UsageTiles />

        <div className="grid grid-cols-1 items-start gap-[18px] xl:grid-cols-[minmax(0,1fr)_370px]">
          <RecentRequests requests={requests} endpoint={endpoint} />
          <div className="flex flex-col gap-[18px]">
            <LoadedNow hasModels={hasModels} />
            <HomeDownloads />
          </div>
        </div>
      </div>
    </AppShellPanel>
  );
}

/** Copies the endpoint from the toolbar and says so for a moment. */
function CopyEndpoint({ endpoint }: { endpoint: string | null }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <Button
      variant="outline"
      className="h-7 px-2.5"
      disabled={!endpoint}
      onClick={async () => {
        if (!endpoint) return;
        try {
          await navigator.clipboard.writeText(endpoint);
          setCopied(true);
        } catch {
          // The webview can refuse clipboard access; the strip still shows it.
          return;
        }
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
      <span aria-live="polite">{copied ? "Copied" : "Copy endpoint"}</span>
    </Button>
  );
}
