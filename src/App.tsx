import { useCallback, useEffect, useRef, useState } from "react";
import { useServerControl } from "@/components/server-controls";
import { isActive } from "@/domain/downloads";
import { isSection, type Section } from "@/domain/sections";
import { DiscoverScreen } from "@/features/discover/discover-screen";
import { DownloadsScreen } from "@/features/downloads/downloads-screen";
import { HomeScreen } from "@/features/home/home-screen";
import { ModelsScreen } from "@/features/models/models-screen";
import { ServerScreen } from "@/features/server/server-screen";
import { SettingsPanel } from "@/features/settings/settings-panel";
import {
  AppShell,
  AppShellBody,
  AppShellMain,
  AppShellNavRow,
  AppShellSidebar,
  AppShellTitleBar,
  NAV,
  type ShellCommand,
} from "@/features/shell/app-shell";
import { CommandPalette } from "@/features/shell/command-palette";
import {
  SidebarLoadedNow,
  SidebarServerCard,
} from "@/features/shell/sidebar-server";
import { watchNavigate } from "@/lib/tauri/window";
import { useDownloadsConnection } from "@/queries/downloads";
import { useModelScan, useModelsWatcher } from "@/queries/models";
import { useServerConnection } from "@/queries/server";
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
  const [paletteOpen, setPaletteOpen] = useState(false);
  const onCommand = useCallback((action: ShellCommand) => {
    if (action === "palette") {
      setPaletteOpen((open) => !open);
      return;
    }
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
    <AppShell onCommand={onCommand}>
      <AppShellTitleBar onOpenPalette={() => setPaletteOpen(true)} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <AppShellBody>
        <AppShellSidebar>
          {NAV.map((item) => (
            <AppShellNavRow
              key={item.section}
              item={item}
              count={counts[item.section]}
            />
          ))}
          <SidebarLoadedNow />
          <SidebarServerCard />
        </AppShellSidebar>
        <AppShellMain>
          <Screen section={section} />
        </AppShellMain>
      </AppShellBody>
    </AppShell>
  );
}
