import { useId, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { useSettings } from "@/queries/settings";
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
import { OptionCard, OptionCardGroup } from "./option-card";
import { SectionCard, SectionHeading } from "./section-card";
import { useSaveSettings, useStartNow } from "./server-actions";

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
    <div className="grid grid-cols-1 items-start gap-3.5 2xl:grid-cols-[5fr_6fr]">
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
    <div className="flex flex-col gap-1.5">
      <span className="font-medium text-muted-foreground text-xs">Address</span>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-md border bg-pane px-3 py-1.5 font-mono text-sm">
          {url}
        </code>
        <CopyButton text={url} label="Copy the address" />
      </div>
      <p className="text-muted-foreground text-xs">
        OpenAI compatible. GET /v1/models lists {count}{" "}
        {count === 1 ? "model" : "models"}.
        {settings.server.mode === "router"
          ? " Apps choose one with the model field."
          : ""}
      </p>
    </div>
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
    <SectionCard label="Who can connect" className="gap-3.5">
      <SectionHeading note="Applies the next time the server starts.">
        Who can connect
      </SectionHeading>
      <OptionCardGroup
        label="Who can connect"
        value={lan ? "lan" : "local"}
        disabled={pending || regenerate.isPending}
        onValueChange={(value) => void choose(value)}
      >
        <OptionCard
          value="local"
          title="This computer only"
          description={
            <>
              Listens on <span className="font-mono">127.0.0.1</span>. Nothing
              else on your network can connect.
            </>
          }
        />
        <OptionCard
          value="lan"
          title="Devices on my network"
          description={
            <>
              Listens on <span className="font-mono">0.0.0.0</span>. Phones and
              other computers on your network can connect.
            </>
          }
        />
      </OptionCardGroup>
      <AddressRow settings={settings} />
      <PortField key={settings.server.port} port={settings.server.port} />
      {lan ? (
        <ApiKeySection
          settings={settings}
          onChanged={() => setKeyChanged(true)}
        />
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
      {stale ? (
        <div className="flex items-center gap-3 rounded-md bg-pane px-3 py-2 text-sm">
          <span className="flex-1 text-muted-foreground">
            The running server still uses the old settings.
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
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2.5 text-sm">
        <label htmlFor={id} className="font-medium">
          Port
        </label>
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
      </div>
      {problem ? (
        <span id={`${id}-problem`} className="text-destructive text-xs">
          {problem}
        </span>
      ) : null}
    </div>
  );
}
