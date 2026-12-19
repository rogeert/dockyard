import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { formatBytes } from "@/domain/bytes";
import { downloadShare, pendingUpdate } from "@/domain/updates";
import { useUpdates } from "@/state/updates";
import pkg from "../../../package.json";
import { SettingsCard, SettingsRow } from "./settings-layout";

export function SettingsAbout() {
  return (
    <>
      <SettingsCard title="About">
        <SettingsRow
          label={`Dockyard ${pkg.version}`}
          description="Runs models on this computer. No accounts, no telemetry."
        />
      </SettingsCard>
      <SettingsUpdates />
    </>
  );
}

function statusLine(
  status: ReturnType<typeof useUpdates.getState>["status"],
  lastCheckedAt: number | null,
): string {
  switch (status.state) {
    case "checking":
      return "Checking for updates…";
    case "current":
      return "Dockyard is up to date.";
    case "available":
      return `Dockyard ${status.update.version} is ready to install.`;
    case "downloading":
      return status.total
        ? `Downloading ${formatBytes(status.received)} of ${formatBytes(status.total)}`
        : `Downloading ${formatBytes(status.received)}`;
    case "installing":
      return "Installing. Dockyard restarts in a moment.";
    case "failed":
      return status.message;
    case "idle":
      return lastCheckedAt
        ? `Last checked ${new Date(lastCheckedAt).toLocaleString()}.`
        : "Not checked yet.";
  }
}

function SettingsUpdates() {
  const { status, autoCheck, lastCheckedAt, setAutoCheck, check, install } =
    useUpdates();
  const update = pendingUpdate(status);
  const share = downloadShare(status);
  const busy =
    status.state === "checking" ||
    status.state === "downloading" ||
    status.state === "installing";

  return (
    <SettingsCard title="Updates">
      <SettingsRow
        label="Check for updates automatically"
        description="Once a day, Dockyard asks GitHub whether a newer version is out. Nothing installs without you."
      >
        <Switch
          checked={autoCheck}
          onCheckedChange={setAutoCheck}
          aria-label="Check for updates automatically"
        />
      </SettingsRow>
      <SettingsRow
        divided
        label={statusLine(status, lastCheckedAt)}
        description={
          update
            ? "The server stops while Dockyard restarts, and starts again only if you start it."
            : undefined
        }
      >
        {update && status.state !== "installing" ? (
          <Button onClick={() => void install()} disabled={busy}>
            {status.state === "failed" ? "Try again" : "Install and restart"}
          </Button>
        ) : (
          <Button
            variant="outline"
            onClick={() => void check()}
            disabled={busy}
          >
            Check now
          </Button>
        )}
      </SettingsRow>
      {share !== null ? (
        <Progress value={share * 100} aria-label="Update download" />
      ) : null}
      {update?.notes ? (
        <div className="flex flex-col gap-1.5 border-t pt-3">
          <span className="font-medium">What's new in {update.version}</span>
          <p className="max-h-60 overflow-y-auto whitespace-pre-wrap text-muted-foreground text-xs leading-relaxed">
            {update.notes}
          </p>
        </div>
      ) : null}
    </SettingsCard>
  );
}
