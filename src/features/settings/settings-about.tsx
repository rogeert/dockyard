import pkg from "../../../package.json";
import { SettingsCard, SettingsRow } from "./settings-layout";

export function SettingsAbout() {
  return (
    <SettingsCard title="About">
      <SettingsRow
        label={`Dockyard ${pkg.version}`}
        description="Runs models on this computer. No accounts, no telemetry."
      />
    </SettingsCard>
  );
}
