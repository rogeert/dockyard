import {
  CircleCheckIcon,
  DownloadIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import type { UpdateStatus } from "@/domain/updates";
import { canUpdate } from "@/lib/tauri/updater";
import { useUpdates } from "@/state/updates";
import pkg from "../../../package.json";
import { SettingsCard, SettingsRow } from "./settings-layout";

export function SettingsAbout() {
  const status = useUpdates((s) => s.status);
  const check = useUpdates((s) => s.check);
  const checkOnStart = useUpdates((s) => s.checkOnStart);
  const setCheckOnStart = useUpdates((s) => s.setCheckOnStart);
  const isBusy = status.kind === "checking" || status.kind === "installing";

  return (
    <>
      <SettingsCard title="Version" hideTitle>
        <SettingsRow
          label={`Dockyard ${pkg.version}`}
          description={<StatusText status={status} />}
        >
          <Button
            variant="outline"
            disabled={!canUpdate || isBusy}
            onClick={() => void check()}
          >
            <RefreshCwIcon
              className={status.kind === "checking" ? "animate-spin" : ""}
            />
            Check now
          </Button>
        </SettingsRow>
        <UpdateDetails status={status} />
      </SettingsCard>
      <SettingsCard title="Automatic checks" hideTitle>
        <SettingsRow
          label="Check when Dockyard starts"
          description="Asks GitHub for the latest version. Nothing about you or your models is sent"
        >
          <Switch
            checked={checkOnStart}
            onCheckedChange={setCheckOnStart}
            aria-label="Check when Dockyard starts"
          />
        </SettingsRow>
      </SettingsCard>
    </>
  );
}

function StatusText({ status }: { status: UpdateStatus }) {
  const common = "flex items-center gap-2";
  if (!canUpdate) {
    return (
      <span className={common}>
        Only an installed Dockyard can update itself
      </span>
    );
  }
  switch (status.kind) {
    case "unknown":
      return <span className={common}>Not checked yet</span>;
    case "checking":
      return <span className={common}>Checking…</span>;
    case "current":
      return (
        <span className={common}>
          <CircleCheckIcon className="size-3.5 text-success" aria-hidden />
          This is the latest version
        </span>
      );
    case "available":
      return (
        <span className={common}>Version {status.version} is available</span>
      );
    case "installing":
      return (
        <span className={common}>Installing version {status.version}…</span>
      );
    case "failed":
      return (
        <span className={common}>
          <TriangleAlertIcon className="size-3.5 text-warning" aria-hidden />
          {status.message}
        </span>
      );
  }
}

function UpdateDetails({ status }: { status: UpdateStatus }) {
  const install = useUpdates((s) => s.install);
  if (status.kind === "available") {
    return (
      <div className="grid gap-3 border-t pt-3">
        {status.notes ? (
          <div className="grid gap-1">
            <h3 className="font-medium text-[13px]">What’s new</h3>
            <p className="max-h-60 select-text overflow-y-auto whitespace-pre-wrap text-[13px] text-muted-foreground">
              {status.notes}
            </p>
          </div>
        ) : null}
        <p className="text-muted-foreground text-xs">
          The server stops while Dockyard restarts
        </p>
        <Button className="justify-self-start" onClick={() => void install()}>
          <DownloadIcon />
          Install and restart
        </Button>
      </div>
    );
  }
  if (status.kind === "installing") {
    return (
      <div className="border-t pt-3">
        <Progress
          value={status.progress === null ? null : status.progress * 100}
          aria-label="Download"
        />
      </div>
    );
  }
  return null;
}
