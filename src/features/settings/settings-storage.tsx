import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/domain/bytes";
import { totalSize } from "@/domain/models";
import { getSettings, pickFolder } from "@/lib/tauri/settings";
import { useModelScan, useOpenModelsFolder } from "@/queries/models";
import { useSettings, useUpdateSettings } from "@/queries/settings";
import { SettingsCard, SettingsRow } from "./settings-layout";

const BUTTON = "h-[34px] rounded-md px-3.5";

export function SettingsStorage() {
  const settings = useSettings();
  const scan = useModelScan();
  const open = useOpenModelsFolder();
  const update = useUpdateSettings();
  const [pickError, setPickError] = useState<string | null>(null);

  const folder = scan.data?.root ?? settings.data?.modelsDir ?? null;
  const summary = scan.data
    ? `${scan.data.models.length} ${scan.data.models.length === 1 ? "model" : "models"}, ${formatBytes(totalSize(scan.data.models))}`
    : scan.isError
      ? "Not available"
      : "Scanning…";

  const change = async () => {
    setPickError(null);
    try {
      const picked = await pickFolder(folder ?? undefined);
      if (!picked) return;
      // Read settings afresh: the Server page may have changed them, and a
      // stale copy would write the old values back.
      const current = await getSettings();
      update.mutate({ ...current, modelsDir: picked });
    } catch (error) {
      setPickError(
        error instanceof Error ? error.message : "The folder could not be set.",
      );
    }
  };

  const error = pickError ?? update.error?.message ?? null;

  return (
    <SettingsCard title="Storage">
      <SettingsRow
        label="Models folder"
        description={
          <>
            Downloads go here, and Dockyard only ever deletes files inside it.
          </>
        }
      />
      <div className="flex items-center gap-2.5 rounded-md border bg-pane px-3 py-2">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span
            className="truncate font-mono text-xs"
            title={folder ?? undefined}
          >
            {folder ?? "Loading…"}
          </span>
          <span className="text-muted-foreground text-xs">{summary}</span>
        </span>
        <Button
          variant="outline"
          className={BUTTON}
          onClick={() => open.mutate()}
          disabled={!folder}
        >
          Open
        </Button>
        <Button
          variant="outline"
          className={BUTTON}
          onClick={change}
          disabled={update.isPending}
        >
          {update.isPending ? "Changing…" : "Change"}
        </Button>
      </div>
      {error || open.error ? (
        <p role="alert" className="text-destructive text-xs">
          {error ?? open.error?.message}
        </p>
      ) : null}
    </SettingsCard>
  );
}
