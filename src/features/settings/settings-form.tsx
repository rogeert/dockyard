import { FolderOpenIcon } from "lucide-react";
import {
  createContext,
  type FormEvent,
  type ReactNode,
  use,
  useId,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  ALL_INTERFACES_HOST,
  isLoopback,
  LOOPBACK_HOST,
  portProblem,
  type Settings,
} from "@/domain/settings";
import { pickFolder } from "@/lib/tauri/settings";
import { useUpdateSettings } from "@/queries/settings";

type Draft = {
  modelsDir: string;
  host: string;
  port: string;
};

type SettingsFormContextValue = {
  draft: Draft;
  setDraft: (change: Partial<Draft>) => void;
  portError: string | null;
  dirty: boolean;
  saving: boolean;
  saveError: string | null;
  reset: () => void;
};

const SettingsFormContext = createContext<SettingsFormContextValue | null>(
  null,
);

function useSettingsForm(): SettingsFormContextValue {
  const context = use(SettingsFormContext);
  if (!context) {
    throw new Error("SettingsForm parts must be inside <SettingsForm>.");
  }
  return context;
}

function toDraft(settings: Settings): Draft {
  return {
    modelsDir: settings.modelsDir,
    host: settings.server.host,
    port: String(settings.server.port),
  };
}

/**
 * Owns the editable copy of the settings. Give it a `key` that changes when
 * the saved settings change, so the draft starts again from them.
 */
export function SettingsForm({
  settings,
  children,
}: {
  settings: Settings;
  children: ReactNode;
}) {
  const saved = toDraft(settings);
  const [draft, setDraftState] = useState(saved);
  const update = useUpdateSettings();

  const portError = portProblem(draft.port);
  const dirty =
    draft.modelsDir !== saved.modelsDir ||
    draft.host !== saved.host ||
    draft.port.trim() !== saved.port;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!dirty || portError || update.isPending) return;
    update.mutate({
      modelsDir: draft.modelsDir,
      server: { host: draft.host, port: Number(draft.port.trim()) },
    });
  };

  const value: SettingsFormContextValue = {
    draft,
    setDraft: (change) => setDraftState((d) => ({ ...d, ...change })),
    portError,
    dirty,
    saving: update.isPending,
    saveError: update.error?.message ?? null,
    reset: () => {
      setDraftState(saved);
      update.reset();
    },
  };

  return (
    <SettingsFormContext value={value}>
      <form onSubmit={onSubmit} className="flex max-w-2xl flex-col gap-6">
        {children}
      </form>
    </SettingsFormContext>
  );
}

export function SettingsFormModelsFolder() {
  const { draft, setDraft } = useSettingsForm();
  const id = useId();

  const choose = async () => {
    const folder = await pickFolder(draft.modelsDir);
    if (folder) setDraft({ modelsDir: folder });
  };

  return (
    <section className="flex flex-col gap-2">
      <Label htmlFor={id}>Models folder</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={draft.modelsDir}
          readOnly
          className="font-mono text-xs"
          aria-describedby={`${id}-hint`}
        />
        <Button type="button" variant="outline" onClick={choose}>
          <FolderOpenIcon />
          Choose…
        </Button>
      </div>
      <p id={`${id}-hint`} className="text-muted-foreground text-xs">
        Downloads go here, and Dockyard only ever deletes files inside it. It is
        created when you save if it does not exist.
      </p>
    </section>
  );
}

export function SettingsFormServer() {
  const { draft, setDraft, portError } = useSettingsForm();
  const portId = useId();
  const networkId = useId();
  const shared = !isLoopback(draft.host);

  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-medium text-sm">Server defaults</h2>
      <div className="flex flex-col gap-2">
        <Label htmlFor={portId}>Port</Label>
        <Input
          id={portId}
          inputMode="numeric"
          value={draft.port}
          onChange={(event) => setDraft({ port: event.target.value })}
          aria-invalid={portError ? true : undefined}
          aria-describedby={`${portId}-hint`}
          className="w-32 font-mono tabular-nums"
        />
        <p
          id={`${portId}-hint`}
          className={
            portError
              ? "text-destructive text-xs"
              : "text-muted-foreground text-xs"
          }
        >
          {portError ?? "llama-server listens on this port."}
        </p>
      </div>
      <div className="flex items-start gap-3">
        <Switch
          id={networkId}
          checked={shared}
          onCheckedChange={(checked) =>
            setDraft({ host: checked ? ALL_INTERFACES_HOST : LOOPBACK_HOST })
          }
          aria-describedby={`${networkId}-hint`}
          className="mt-0.5"
        />
        <div className="flex flex-col gap-1">
          <Label htmlFor={networkId}>Allow other devices on the network</Label>
          <p id={`${networkId}-hint`} className="text-muted-foreground text-xs">
            {shared
              ? `Listening on ${draft.host}. Anyone on your network can use the server, without a password.`
              : `Listening on ${draft.host}. Only this computer can use the server.`}
          </p>
        </div>
      </div>
    </section>
  );
}

export function SettingsFormActions() {
  const { dirty, portError, saving, saveError, reset } = useSettingsForm();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Button type="submit" disabled={!dirty || portError !== null || saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={reset}
          disabled={!dirty || saving}
        >
          Discard changes
        </Button>
      </div>
      {saveError ? (
        <p role="alert" className="text-destructive text-sm">
          {saveError}
        </p>
      ) : null}
    </div>
  );
}
