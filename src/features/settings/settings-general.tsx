import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { formatAge } from "@/domain/models";
import {
  type GeneralSettings,
  IDLE_UNLOAD_CHOICES,
  idleUnloadLabel,
} from "@/domain/settings";
import { useNow } from "@/lib/use-now";
import { useCheckModelUpdates, useModelUpdates } from "@/queries/model-updates";
import { useSettings } from "@/queries/settings";
import { useLayout } from "@/state/layout";
import { useSaveSettings } from "../server/server-actions";
import { SettingsCard, SettingsRow } from "./settings-layout";

function SaveError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-destructive text-xs">
      {message}
    </p>
  );
}

/** General: what happens at sign-in, when idle models unload, model updates. */
export function SettingsGeneral() {
  const settings = useSettings();
  const { save, pending, error } = useSaveSettings();
  const general = settings.data?.general;

  if (!general) {
    return (
      <p className="text-muted-foreground" role="status">
        {settings.isError ? "Settings could not be read." : "Loading settings…"}
      </p>
    );
  }

  const change = (patch: Partial<GeneralSettings>) =>
    save((current) => ({
      ...current,
      general: { ...current.general, ...patch },
    })).catch(() => {
      // The message shows below, from the save hook.
    });

  const choices = IDLE_UNLOAD_CHOICES.some(
    (c) => c.minutes === general.idleUnloadMinutes,
  )
    ? IDLE_UNLOAD_CHOICES.map((c) => ({ value: c.minutes, label: c.label }))
    : [
        ...IDLE_UNLOAD_CHOICES.map((c) => ({
          value: c.minutes,
          label: c.label,
        })),
        {
          value: general.idleUnloadMinutes,
          label: idleUnloadLabel(general.idleUnloadMinutes),
        },
      ];

  return (
    <>
      <SettingsCard title="Startup">
        <SettingsRow
          label="Open Dockyard when you sign in"
          description="Starts hidden in the tray."
        >
          <Switch
            aria-label="Open Dockyard when you sign in"
            checked={general.launchAtLogin}
            disabled={pending}
            onCheckedChange={(checked) => change({ launchAtLogin: checked })}
          />
        </SettingsRow>
        <SettingsRow
          divided
          label="Start the server when Dockyard opens"
          description="Uses the last mode; single mode loads the last model you used."
        >
          <Switch
            aria-label="Start the server when Dockyard opens"
            checked={general.startServerOnOpen}
            disabled={pending}
            onCheckedChange={(checked) =>
              change({ startServerOnOpen: checked })
            }
          />
        </SettingsRow>
        <SaveError message={error} />
      </SettingsCard>

      <SettingsCard title="Memory">
        <SettingsRow
          label="Unload idle models"
          description="The next request loads the model again. Applies the next time the server starts."
        >
          <Select
            value={general.idleUnloadMinutes}
            items={choices}
            disabled={pending}
            onValueChange={(value) => {
              if (typeof value === "number") {
                change({ idleUnloadMinutes: value });
              }
            }}
          >
            <SelectTrigger aria-label="Unload idle models" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {choices.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
        <SaveError message={error} />
      </SettingsCard>

      <ModelUpdatesCard
        enabled={general.checkModelUpdates}
        pending={pending}
        error={error}
        onToggle={(checked) => change({ checkModelUpdates: checked })}
      />
    </>
  );
}

function ModelUpdatesCard({
  enabled,
  pending,
  error,
  onToggle,
}: {
  enabled: boolean;
  pending: boolean;
  error: string | null;
  onToggle: (checked: boolean) => void;
}) {
  const updates = useModelUpdates();
  const check = useCheckModelUpdates();
  const showSection = useLayout((s) => s.showSection);
  const now = useNow(60_000, true);
  const checkedAt = (check.data ?? updates.data)?.checkedAt ?? null;
  const found = (check.data ?? updates.data)?.updates.length ?? 0;

  const lastChecked =
    checkedAt === null
      ? "Not checked yet."
      : `Last checked ${formatAge(checkedAt / 1000, now)}.`;

  return (
    <SettingsCard title="Model updates">
      <SettingsRow
        label="Check for model updates every day"
        description="Compares your models with Hugging Face. Nothing downloads without you."
      >
        <Switch
          aria-label="Check for model updates every day"
          checked={enabled}
          disabled={pending}
          onCheckedChange={onToggle}
        />
      </SettingsRow>
      <SaveError message={error} />
      <SettingsRow
        divided
        label={lastChecked}
        description={
          check.isError ? (
            <span role="alert" className="text-destructive">
              {check.error.message}
            </span>
          ) : check.isSuccess || checkedAt !== null ? (
            <span role="status">
              {found === 0
                ? "Everything is up to date."
                : `${found} ${found === 1 ? "update" : "updates"} found. `}
              {found > 0 ? (
                <Button
                  variant="link"
                  size="xs"
                  className="h-auto p-0 text-xs"
                  onClick={() => showSection("models")}
                >
                  View in Models
                </Button>
              ) : null}
            </span>
          ) : undefined
        }
      >
        <Button
          variant="outline"
          disabled={check.isPending}
          onClick={() => check.mutate()}
        >
          {check.isPending ? (
            <Loader2Icon className="animate-spin" data-icon="inline-start" />
          ) : null}
          {check.isPending ? "Checking…" : "Check now"}
        </Button>
      </SettingsRow>
    </SettingsCard>
  );
}
