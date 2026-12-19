import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useSettings } from "@/queries/settings";
import {
  SettingsForm,
  SettingsFormActions,
  SettingsFormModelsFolder,
  SettingsFormServer,
} from "./settings-form";

export function SettingsPanel() {
  const settings = useSettings();

  if (settings.isPending) {
    return (
      <p className="text-muted-foreground text-sm" aria-live="polite">
        Loading settings…
      </p>
    );
  }

  if (settings.isError) {
    return (
      <Card role="alert" className="max-w-2xl">
        <CardHeader>
          <CardTitle>Settings could not be loaded</CardTitle>
          <CardDescription>{settings.error.message}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <SettingsForm key={JSON.stringify(settings.data)} settings={settings.data}>
      <SettingsFormModelsFolder />
      <SettingsFormServer />
      <SettingsFormActions />
    </SettingsForm>
  );
}
