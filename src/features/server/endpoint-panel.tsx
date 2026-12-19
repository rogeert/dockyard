import { TriangleAlertIcon } from "lucide-react";
import { useId, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  buildSample,
  SAMPLE_LABELS,
  SAMPLE_LANGUAGES,
  type SampleLanguage,
  sampleModelName,
} from "@/domain/endpoint";
import { apiName } from "@/domain/models";
import {
  ALL_INTERFACES_HOST,
  endpointUrl,
  isLoopback,
  LOOPBACK_HOST,
  portProblem,
  type Settings,
} from "@/domain/settings";
import { useModelScan } from "@/queries/models";
import { useSettings } from "@/queries/settings";
import { useServer } from "@/state/server";
import { CodeBlock } from "./code-block";
import { SegmentedChoice } from "./option-card";
import { SectionCard, SectionHeading, SettingField } from "./section-card";
import { useSaveSettings, useStartNow } from "./server-actions";

/** Connection: who can connect, where, and an example request. */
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
    <SectionCard label="Connection">
      <SectionHeading>Connection</SectionHeading>
      <AccessCard settings={settings.data} />
      <AddressRow settings={settings.data} />
      <SamplesCard settings={settings.data} />
    </SectionCard>
  );
}

function AddressRow({ settings }: { settings: Settings }) {
  const scan = useModelScan();
  const url = endpointUrl(settings.server);
  const installed = (scan.data?.models ?? []).filter((m) => m.complete).length;
  const count = settings.server.mode === "router" ? installed : 1;
  return (
    <>
      <div className="grid grid-cols-[1fr_5rem] gap-2">
        <SettingField label="Address">
          <div className="flex h-7 min-w-0 items-center rounded-md border border-line-strong bg-background pr-0.5 pl-2">
            <code className="min-w-0 flex-1 truncate font-mono text-xs">
              {url}
            </code>
            <CopyButton text={url} label="Copy the address" />
          </div>
        </SettingField>
        <PortField key={settings.server.port} port={settings.server.port} />
      </div>
      <p className="text-muted-foreground text-xs">
        OpenAI compatible. GET /v1/models lists {count}{" "}
        {count === 1 ? "model" : "models"}.
      </p>
    </>
  );
}

function AccessCard({ settings }: { settings: Settings }) {
  const status = useServer((s) => s.status);
  const { save, pending, error } = useSaveSettings();
  const { startIn } = useStartNow();
  const host = settings.server.host;
  const lan = !isLoopback(host);
  const running = status.state === "running" || status.state === "starting";
  // What listens now can differ from what is saved until the next start.
  const stale =
    running &&
    (status.model.host !== host || status.model.port !== settings.server.port);

  return (
    <>
      <SettingField label="Who can connect">
        <SegmentedChoice
          label="Who can connect"
          value={lan ? "lan" : "local"}
          disabled={pending}
          onValueChange={(value) => {
            const next = value === "lan" ? ALL_INTERFACES_HOST : LOOPBACK_HOST;
            if (next === host) return;
            void save((current) => ({
              ...current,
              server: { ...current.server, host: next },
            }));
          }}
          options={[
            {
              value: "local",
              title: "This computer",
              description: (
                <>
                  Listens on <span className="font-mono">127.0.0.1</span>.
                  Nothing else on your network can connect.
                </>
              ),
            },
            {
              value: "lan",
              title: "My network",
              description: (
                <>
                  Listens on <span className="font-mono">0.0.0.0</span>. Phones
                  and other computers on your network can connect.
                </>
              ),
            },
          ]}
        />
      </SettingField>
      {lan ? (
        <p className="flex items-start gap-2 rounded-md bg-warning-soft px-3 py-2 text-warning text-xs">
          <TriangleAlertIcon
            aria-hidden="true"
            className="mt-0.5 size-3.5 shrink-0"
          />
          There is no password yet. Anyone on your network can use the server
          and the models on it.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
      {stale ? (
        <div className="flex items-center gap-3 text-[12.5px]">
          <span className="text-muted-foreground">
            The running server still uses the old address.
          </span>
          <Button
            size="xs"
            variant="outline"
            onClick={() => startIn(settings.server.mode)}
          >
            Restart now
          </Button>
        </div>
      ) : null}
    </>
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
    <SettingField label="Port" htmlFor={id}>
      <Input
        id={id}
        inputMode="numeric"
        value={text}
        disabled={pending}
        aria-invalid={problem !== null}
        aria-describedby={problem ? `${id}-problem` : undefined}
        className="h-7 font-mono tabular-nums"
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
      />
      {problem ? (
        <span id={`${id}-problem`} className="text-destructive text-xs">
          {problem}
        </span>
      ) : null}
    </SettingField>
  );
}

function SamplesCard({ settings }: { settings: Settings }) {
  const scan = useModelScan();
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const [language, setLanguage] = useState<SampleLanguage>("curl");
  const url = endpointUrl(settings.server);

  const installed = (scan.data?.models ?? []).filter((m) => m.complete);
  const first = installed[0];
  const model = sampleModelName([
    status.state === "running" && status.model.mode === "single"
      ? status.model.name
      : null,
    settings.server.mode === "router" ? routerModels[0]?.alias : null,
    first ? apiName(first, installed) : null,
  ]);
  const sample = buildSample(language, url, model);

  return (
    <Tabs
      value={language}
      onValueChange={(value) => {
        const next = SAMPLE_LANGUAGES.find((l) => l === value);
        if (next) setLanguage(next);
      }}
      className="gap-1.5"
    >
      <div className="flex items-center gap-2">
        <span className="flex-1 font-semibold text-[11.5px] text-muted-foreground">
          Example request
        </span>
        <TabsList aria-label="Language">
          {SAMPLE_LANGUAGES.map((l) => (
            <TabsTrigger key={l} value={l} className="px-3">
              {SAMPLE_LABELS[l]}
            </TabsTrigger>
          ))}
        </TabsList>
        <CopyButton
          text={sample}
          label={`Copy the ${SAMPLE_LABELS[language]} example`}
        />
      </div>
      {SAMPLE_LANGUAGES.map((l) => (
        <TabsContent key={l} value={l}>
          <CodeBlock label={`${SAMPLE_LABELS[l]} example`}>
            {buildSample(l, url, model)}
          </CodeBlock>
        </TabsContent>
      ))}
      {first ? null : (
        <p className="text-muted-foreground text-xs">
          Download a model and its name appears in these examples.
        </p>
      )}
    </Tabs>
  );
}
