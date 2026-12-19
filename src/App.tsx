import type { Section } from "@/domain/sections";
import { DiscoverScreen } from "@/features/discover/discover-screen";
import { HomeScreen } from "@/features/home/home-screen";
import { ModelsScreen } from "@/features/models/models-screen";
import { ServerDock } from "@/features/server/server-dock";
import { SettingsPanel } from "@/features/settings/settings-panel";
import {
  AppShell,
  AppShellBody,
  AppShellMain,
  AppShellRail,
  AppShellScreen,
  AppShellTitleBar,
} from "@/features/shell/app-shell";
import { useDownloadsConnection } from "@/queries/downloads";
import { useModelsWatcher } from "@/queries/models";
import { useServerConnection } from "@/queries/server";
import { useLayout } from "@/state/layout";

function Screen({ section }: { section: Section }) {
  switch (section) {
    case "home":
      return <HomeScreen />;
    case "models":
      return <ModelsScreen />;
    case "discover":
      return <DiscoverScreen />;
    case "settings":
      return <SettingsPanel />;
  }
}

export function App() {
  useServerConnection();
  useDownloadsConnection();
  useModelsWatcher();
  const section = useLayout((s) => s.section);
  const logOpen = useLayout((s) => s.logOpen);
  return (
    <AppShell>
      <AppShellTitleBar />
      <AppShellBody>
        <AppShellRail />
        <AppShellMain>
          <AppShellScreen>
            <Screen section={section} />
          </AppShellScreen>
          {/* Home has its own server panel; the dock still opens there for the log. */}
          {section !== "home" || logOpen ? <ServerDock /> : null}
        </AppShellMain>
      </AppShellBody>
    </AppShell>
  );
}
