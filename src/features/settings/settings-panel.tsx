import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useSettings } from "@/queries/settings";
import { SettingsAppearance } from "./settings-appearance";
import {
  SettingsForm,
  SettingsFormActions,
  SettingsFormLaunch,
  SettingsFormModels,
  SettingsFormModelsFolder,
  SettingsFormServer,
} from "./settings-form";
import { SettingsGroup, SettingsPage } from "./settings-layout";

export function SettingsPanel() {
  const settings = useSettings();

  return (
    <SettingsPage title="Settings">
      <SettingsAppearance />
      {settings.isPending ? (
        <p className="text-muted-foreground text-sm" aria-live="polite">
          Loading settings…
        </p>
      ) : settings.isError ? (
        <Card role="alert">
          <CardHeader>
            <CardTitle>Settings could not be loaded</CardTitle>
            <CardDescription>{settings.error.message}</CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <SettingsForm
          key={JSON.stringify(settings.data)}
          settings={settings.data}
        >
          <SettingsGroup title="Storage">
            <SettingsFormModelsFolder />
          </SettingsGroup>
          <SettingsGroup title="Server">
            <SettingsFormServer />
          </SettingsGroup>
          <SettingsGroup title="Models offered">
            <SettingsFormModels />
          </SettingsGroup>
          <SettingsGroup title="How models run">
            <SettingsFormLaunch />
          </SettingsGroup>
          <SettingsFormActions />
        </SettingsForm>
      )}
    </SettingsPage>
  );
}
