import { useCallback, useEffect, useRef, useState } from "react";
import { useServerControl } from "@/components/server-controls";
import { isActive } from "@/domain/downloads";
import { isSection, type Section } from "@/domain/sections";
import { DiscoverScreen } from "@/features/discover/discover-screen";
import { DownloadsScreen } from "@/features/downloads/downloads-screen";
import { LibraryScreen } from "@/features/library/library-screen";
import { ServerScreen } from "@/features/server/server-screen";
import { SettingsPanel } from "@/features/settings/settings-panel";
import {
  AppShell,
  AppShellMain,
  AppShellTitleBar,
  type ShellCommand,
} from "@/features/shell/app-shell";
import { CommandPalette } from "@/features/shell/command-palette";
import { Dock } from "@/features/shell/dock";
import { watchNavigate } from "@/lib/tauri/window";
import { useDownloadsConnection } from "@/queries/downloads";
import { useModelsWatcher } from "@/queries/models";
import { useServerConnection } from "@/queries/server";
import { useDownloads } from "@/state/downloads";
import { useLayout } from "@/state/layout";

function Screen({ section }: { section: Section }) {
  switch (section) {
    case "library":
      return <LibraryScreen />;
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
  const downloads = useDownloads(
    (s) => s.downloads.filter((d) => isActive(d.state)).length,
  );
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
      <AppShellTitleBar downloads={downloads} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <AppShellMain>
        <Screen section={section} />
      </AppShellMain>
      <Dock />
    </AppShell>
  );
}
