import { useCallback, useEffect, useRef, useState } from "react";
import {
  ErrorBoundary,
  ErrorScreen,
  ErrorScreenActions,
  ErrorScreenDetails,
  ErrorScreenHeader,
  ErrorScreenRetry,
} from "@/components/error-screen";
import { useServerControl } from "@/components/server-controls";
import { Button } from "@/components/ui/button";
import { isActive } from "@/domain/downloads";
import { isSection, type Section } from "@/domain/sections";
import { DiscoverScreen } from "@/features/discover/discover-screen";
import { DownloadsScreen } from "@/features/downloads/downloads-screen";
import { HomeScreen } from "@/features/home/home-screen";
import { ModelsScreen } from "@/features/models/models-screen";
import { PlaygroundScreen } from "@/features/playground/playground-screen";
import { ServerScreen } from "@/features/server/server-screen";
import { SettingsPanel } from "@/features/settings/settings-panel";
import {
  AppShell,
  AppShellBody,
  AppShellMain,
  AppShellNavRow,
  AppShellSidebar,
  AppShellSidebarBody,
  AppShellSidebarFooter,
  AppShellTitleBar,
  NAV,
} from "@/features/shell/app-shell";
import {
  SidebarDownloads,
  SidebarHold,
  SidebarServer,
} from "@/features/shell/sidebar-server";
import { TitleBarUpdatePill } from "@/features/shell/update-pill";
import { watchNavigate, watchVisibility } from "@/lib/tauri/window";
import { useUpdateCheck } from "@/lib/use-update-check";
import { useDownloadsConnection } from "@/queries/downloads";
import { useModelScan, useModelsWatcher } from "@/queries/models";
import { useServerConnection } from "@/queries/server";
import { useSystemSamples } from "@/queries/system";
import { useDownloads } from "@/state/downloads";
import { useLayout } from "@/state/layout";

function Screen({ section }: { section: Section }) {
  switch (section) {
    case "home":
      return <HomeScreen />;
    case "models":
      return <ModelsScreen />;
    case "discover":
      return <DiscoverScreen />;
    case "downloads":
      return <DownloadsScreen />;
    case "server":
      return <ServerScreen />;
    case "playground":
      return <PlaygroundScreen />;
    case "settings":
      return <SettingsPanel />;
  }
}

/** Counts beside the navigation rows: models installed, downloads going. */
function useNavCounts(): Partial<Record<Section, number>> {
  const scan = useModelScan();
  const downloads = useDownloads((s) => s.downloads);
  return {
    models: scan.data?.models.length ?? 0,
    downloads: downloads.filter((d) => isActive(d.state)).length,
  };
}

export function App() {
  useServerConnection();
  useDownloadsConnection();
  useModelsWatcher();
  useUpdateCheck();
  // The sidebar shows live memory on every page; sampling stops while the
  // window sits hidden in the tray.
  const [visible, setVisible] = useState(true);
  useEffect(() => watchVisibility(setVisible), []);
  useSystemSamples(visible);
  const section = useLayout((s) => s.section);
  useEffect(
    () =>
      watchNavigate((next) => {
        if (isSection(next)) useLayout.getState().showSection(next);
      }),
    [],
  );
  const counts = useNavCounts();
  const control = useServerControl();
  // The shortcut listener is bound once; it reads the latest control here.
  const latest = useRef(control);
  latest.current = control;
  const onServerShortcut = useCallback((action: "start" | "stop") => {
    const { status, blocker, pending, start, stop } = latest.current;
    if (action === "stop") {
      if (status.state === "running" || status.state === "starting") stop();
    } else if (
      (status.state === "stopped" || status.state === "crashed") &&
      !blocker &&
      !pending
    ) {
      start();
    }
  }, []);

  return (
    <AppShell onServerShortcut={onServerShortcut}>
      <AppShellTitleBar>
        <TitleBarUpdatePill />
      </AppShellTitleBar>
      <AppShellBody>
        <AppShellSidebar>
          <AppShellSidebarBody>
            {NAV.map((item) => (
              <AppShellNavRow
                key={item.section}
                item={item}
                count={counts[item.section]}
              />
            ))}
            <SidebarHold />
            <SidebarDownloads />
          </AppShellSidebarBody>
          <SidebarServer />
          <AppShellSidebarFooter />
        </AppShellSidebar>
        <AppShellMain>
          {/* A crash in one screen stays in that screen: the sidebar, the
              server and the other screens keep working. */}
          <ErrorBoundary
            resetKey={section}
            fallback={(caught, reset) => (
              <ErrorScreen
                caught={caught}
                where={`the ${section} screen`}
                className="rounded-2xl border bg-background"
              >
                <ErrorScreenHeader title="This screen ran into a problem" />
                <ErrorScreenActions>
                  <ErrorScreenRetry onRetry={reset} />
                  {section === "home" ? null : (
                    <Button
                      variant="outline"
                      onClick={() => useLayout.getState().showSection("home")}
                    >
                      Go to Home
                    </Button>
                  )}
                </ErrorScreenActions>
                <ErrorScreenDetails />
              </ErrorScreen>
            )}
          >
            <Screen section={section} />
          </ErrorBoundary>
        </AppShellMain>
      </AppShellBody>
    </AppShell>
  );
}
