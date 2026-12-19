import type { Section } from "@/domain/sections";
import { DiscoverScreen } from "@/features/discover/discover-screen";
import { HomeScreen } from "@/features/home/home-screen";
import { ModelsScreen } from "@/features/models/models-screen";
import { ServerDock } from "@/features/server/server-dock";
import { SettingsPanel } from "@/features/settings/settings-panel";
import {
  AppShell,
  AppShellMain,
  AppShellRail,
  AppShellScreen,
} from "@/features/shell/app-shell";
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
  const section = useLayout((s) => s.section);
  return (
    <AppShell>
      <AppShellRail />
      <AppShellMain>
        <AppShellScreen>
          <Screen section={section} />
        </AppShellScreen>
        {section === "home" ? null : <ServerDock />}
      </AppShellMain>
    </AppShell>
  );
}
