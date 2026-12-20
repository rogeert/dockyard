import {
  EyeIcon,
  EyeOffIcon,
  KeyRoundIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useId, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { maskKey } from "@/domain/clients";
import type { Settings } from "@/domain/settings";
import { useApiKey, useRegenerateApiKey } from "@/queries/api-key";
import { useSaveSettings } from "@/queries/settings";

/**
 * The API key switch for a server open to the network, with the key itself.
 * `onChanged` is called after a change that a running server only picks up
 * at its next start.
 */
export function ApiKeySection({
  settings,
  onChanged,
}: {
  settings: Settings;
  onChanged: () => void;
}) {
  const required = settings.server.requireApiKey;
  const key = useApiKey();
  const regenerate = useRegenerateApiKey();
  const { save, pending, error } = useSaveSettings();
  const [reveal, setReveal] = useState(false);
  const switchId = useId();

  const toggle = async (next: boolean) => {
    // The key is made when the switch first goes on, so it can be shown and copied at once.
    if (next && !key.data) await regenerate.mutateAsync();
    await save((current) => ({
      ...current,
      server: { ...current.server, requireApiKey: next },
    }));
    onChanged();
  };

  const busy = pending || regenerate.isPending || key.isPending;
  const failure = error ?? regenerate.error?.message ?? null;

  return (
    <div className="flex flex-col gap-3 border-t pt-3">
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <label htmlFor={switchId} className="font-medium text-sm">
            Require an API key
          </label>
          <span className="text-muted-foreground text-xs">
            Apps send it as a bearer token. Strongly advised on a network.
          </span>
        </div>
        <Switch
          id={switchId}
          checked={required}
          disabled={busy}
          onCheckedChange={(next) => void toggle(next)}
        />
      </div>

      {required ? (
        <KeyRow
          value={key.data ?? null}
          loading={key.isPending}
          reveal={reveal}
          onReveal={() => setReveal(!reveal)}
          disabled={busy}
          onReplace={async () => {
            await regenerate.mutateAsync();
            onChanged();
          }}
        />
      ) : (
        <p className="flex items-start gap-2 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
          <TriangleAlertIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0"
          />
          Anyone on your network can use your models and GPU.
        </p>
      )}
      {failure ? (
        <p role="alert" className="text-destructive text-xs">
          {failure}
        </p>
      ) : null}
    </div>
  );
}

function KeyRow({
  value,
  loading,
  reveal,
  onReveal,
  disabled,
  onReplace,
}: {
  value: string | null;
  loading: boolean;
  reveal: boolean;
  onReveal: () => void;
  disabled: boolean;
  onReplace: () => Promise<void>;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <code className="flex h-8 min-w-0 flex-1 items-center truncate rounded-md border bg-pane px-2.5 font-mono text-xs">
          <span className="sr-only">API key: </span>
          {loading
            ? "…"
            : value === null
              ? "No key yet"
              : reveal
                ? value
                : maskKey(value)}
        </code>
        {value ? (
          <>
            <Button
              variant="outline"
              size="xs"
              aria-pressed={reveal}
              onClick={onReveal}
            >
              {reveal ? <EyeOffIcon /> : <EyeIcon />}
              {reveal ? "Hide" : "Show"}
            </Button>
            <CopyButton text={value} label="Copy the API key" />
          </>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <span className="flex-1 text-muted-foreground text-xs">
          Stored in Dockyard&rsquo;s settings folder, never sent anywhere.
        </span>
        <NewKeyButton
          replacing={value !== null}
          disabled={disabled}
          onConfirm={onReplace}
        />
      </div>
    </div>
  );
}

function NewKeyButton({
  replacing,
  disabled,
  onConfirm,
}: {
  replacing: boolean;
  disabled: boolean;
  onConfirm: () => Promise<void>;
}) {
  if (!replacing) {
    return (
      <Button
        variant="outline"
        size="xs"
        disabled={disabled}
        onClick={() => void onConfirm()}
      >
        <KeyRoundIcon />
        Make a key
      </Button>
    );
  }
  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={<Button variant="outline" size="xs" disabled={disabled} />}
      >
        <KeyRoundIcon />
        New key
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Replace the API key?</AlertDialogTitle>
          <AlertDialogDescription>
            Apps that use the current key stop working once the server restarts.
            You then paste the new key into each of them.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep current key</AlertDialogCancel>
          <AlertDialogAction onClick={() => void onConfirm()}>
            Make a new key
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
