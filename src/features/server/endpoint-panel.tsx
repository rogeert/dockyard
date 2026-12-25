import { useId, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  ALL_INTERFACES_HOST,
  endpointUrl,
  isLoopback,
  LOOPBACK_HOST,
  portProblem,
  type Settings,
} from "@/domain/settings";
import { useApiKey, useRegenerateApiKey } from "@/queries/api-key";
import { useModelScan } from "@/queries/models";
import { useSaveSettings, useSettings } from "@/queries/settings";
import { useServer } from "@/state/server";
import { ApiKeySection } from "./api-key-section";
import {
  ConnectApp,
  ConnectAppCode,
  ConnectAppHeading,
  ConnectAppModel,
  ConnectAppSteps,
  ConnectAppTabs,
} from "./connect-app";
import { SectionCard, SettingRow } from "./section-card";
import { useStartNow } from "./server-actions";

/** The "Endpoint" tab: where apps connect, who may, and how to try it. */
export function EndpointPanel() {
  const settings = useSettings();
  if (settings.isPending) {
    return <p className="text-muted-foreground text-sm">Loading settings…</p>;
  }
  if (!settings.data) {
    return (
      <p role="alert" className="text-destructive text-sm">
        {settings.error?.message ?? "The settings could not be read."}
      </p>
    );
  }
  return (
    <div className="grid grid-cols-1 items-start gap-4 2xl:grid-cols-[5fr_6fr]">
      <AccessCard settings={settings.data} />
      <ConnectApp settings={settings.data}>
        <ConnectAppHeading />
        <ConnectAppTabs />
        <ConnectAppSteps />
        <ConnectAppCode />
        <ConnectAppModel />
      </ConnectApp>
    </div>
  );
}

function AddressRow({ settings }: { settings: Settings }) {
  const scan = useModelScan();
  const url = endpointUrl(settings.server);
  const installed = (scan.data?.models ?? []).filter((m) => m.complete).length;
  const count = settings.server.mode === "router" ? installed : 1;
  return (
    <SettingRow
      title="Address"
      description={`OpenAI compatible. GET /v1/models lists ${count} ${count === 1 ? "model" : "models"}`}
    >
      <code className="min-w-0 truncate rounded-md bg-accent px-2 py-1 font-mono text-xs leading-5">
        {url}
      </code>
      <CopyButton text={url} label="Copy the address" />
    </SettingRow>
  );
}

function AccessCard({ settings }: { settings: Settings }) {
  const status = useServer((s) => s.status);
  const { save, pending, error } = useSaveSettings();
  const { startIn } = useStartNow();
  const apiKey = useApiKey();
  const regenerate = useRegenerateApiKey();
  const [keyChanged, setKeyChanged] = useState(false);
  const host = settings.server.host;
  const lan = !isLoopback(host);
  const running = status.state === "running" || status.state === "starting";
  // What listens now can differ from what is saved until the next start.
  const stale =
    running &&
    (keyChanged ||
      status.model.host !== host ||
      status.model.port !== settings.server.port);

  const choose = async (value: string) => {
    const next = value === "lan" ? ALL_INTERFACES_HOST : LOOPBACK_HOST;
    if (next === host) return;
    // The first time the server opens to the network, a key is on by default.
    const firstTime =
      next === ALL_INTERFACES_HOST &&
      !settings.server.requireApiKey &&
      apiKey.isSuccess &&
      apiKey.data === null;
    if (firstTime) await regenerate.mutateAsync();
    await save((current) => ({
      ...current,
      server: {
        ...current.server,
        host: next,
        requireApiKey: firstTime ? true : current.server.requireApiKey,
      },
    }));
    if (firstTime) setKeyChanged(true);
  };

  return (
    <SectionCard label="Who can connect" className="gap-0 divide-y py-1">
      <SettingRow
        title="Who can connect"
        description={
          lan
            ? "Listens on 0.0.0.0, so phones and other computers on your network can connect"
            : "Listens on 127.0.0.1, so nothing else on your network can connect"
        }
      >
        <ToggleGroup
          aria-label="Who can connect"
          variant="outline"
          spacing={0}
          value={[lan ? "lan" : "local"]}
          disabled={pending || regenerate.isPending}
          onValueChange={(values) => {
            if (values[0] !== undefined) void choose(values[0]);
          }}
        >
          <ToggleGroupItem value="local">This computer</ToggleGroupItem>
          <ToggleGroupItem value="lan">My network</ToggleGroupItem>
        </ToggleGroup>
      </SettingRow>
      <AddressRow settings={settings} />
      <PortField key={settings.server.port} port={settings.server.port} />
      {lan ? (
        <ApiKeySection
          settings={settings}
          onChanged={() => setKeyChanged(true)}
        />
      ) : null}
      {error ? (
        <p role="alert" className="py-3 text-destructive text-xs">
          {error}
        </p>
      ) : null}
      {stale ? (
        <div className="flex items-center gap-3 py-3">
          <span className="flex-1 text-muted-foreground">
            The running server still uses the old settings
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (startIn(settings.server.mode)) setKeyChanged(false);
            }}
          >
            Restart now
          </Button>
        </div>
      ) : null}
    </SectionCard>
  );
}

function PortField({ port }: { port: number }) {
  const { save, pending } = useSaveSettings();
  const [text, setText] = useState(String(port));
  const id = useId();
  const problem = portProblem(text);
  const dirty = text.trim() !== String(port);

  const commit = () => {
    if (problem || !dirty) return;
    void save((current) => ({
      ...current,
      server: { ...current.server, port: Number(text.trim()) },
    }));
  };

  return (
    <SettingRow
      title={<label htmlFor={id}>Port</label>}
      description={
        problem ? (
          <span id={`${id}-problem`} className="text-destructive">
            {problem}
          </span>
        ) : (
          "Changes here apply the next time the server starts"
        )
      }
    >
      <Input
        id={id}
        inputMode="numeric"
        value={text}
        disabled={pending}
        aria-invalid={problem !== null}
        aria-describedby={problem ? `${id}-problem` : undefined}
        className="h-8 w-24 font-mono tabular-nums"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
      />
      <Button
        size="sm"
        variant="outline"
        disabled={pending || problem !== null || !dirty}
        onClick={commit}
      >
        Save port
      </Button>
    </SettingRow>
  );
}
