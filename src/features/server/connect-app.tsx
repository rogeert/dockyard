import { createContext, type ReactNode, use, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  CLIENT_APPS,
  CLIENT_LABELS,
  type ClientApp,
  type ClientSetup,
  clientSetup,
  defaultModelName,
  isClientApp,
  maskKey,
} from "@/domain/clients";
import { apiName } from "@/domain/models";
import { endpointUrl, type Settings } from "@/domain/settings";
import { useApiKey } from "@/queries/api-key";
import { useModelScan } from "@/queries/models";
import { useServer } from "@/state/server";
import { CodeBlock } from "./code-block";
import { SectionCard, SectionHeading } from "./section-card";

type ConnectContext = {
  app: ClientApp;
  setApp: (app: ClientApp) => void;
  model: string;
  setModel: (name: string) => void;
  modelNames: string[];
  /** Steps and snippet with the real key, for copying. */
  setup: ClientSetup;
  /** The same with the key masked, for the screen. */
  shown: ClientSetup;
  hasKey: boolean;
};

const ConnectState = createContext<ConnectContext | null>(null);

function useConnect(): ConnectContext {
  const context = use(ConnectState);
  if (!context) throw new Error("Connect parts must be inside <ConnectApp>.");
  return context;
}

/** Owns the chosen app and model; the caller arranges the parts. */
export function ConnectApp({
  settings,
  children,
}: {
  settings: Settings;
  children: ReactNode;
}) {
  const scan = useModelScan();
  const status = useServer((s) => s.status);
  const routerModels = useServer((s) => s.models);
  const apiKey = useApiKey();
  const [app, setApp] = useState<ClientApp>("openwebui");
  const [picked, setPicked] = useState<string | null>(null);

  const installed = (scan.data?.models ?? []).filter((m) => m.complete);
  const modelNames = installed.map((m) => apiName(m, installed));
  const fallback = defaultModelName([
    status.state === "running" && status.model.mode === "single"
      ? status.model.name
      : null,
    settings.server.mode === "router" ? routerModels[0]?.alias : null,
    modelNames[0],
  ]);
  const model = picked && modelNames.includes(picked) ? picked : fallback;

  const key = settings.server.requireApiKey ? (apiKey.data ?? null) : null;
  const baseUrl = endpointUrl(settings.server);
  const setup = clientSetup(app, { baseUrl, model, apiKey: key });
  const shown = clientSetup(app, {
    baseUrl,
    model,
    apiKey: key ? maskKey(key) : null,
  });

  return (
    <ConnectState
      value={{
        app,
        setApp,
        model,
        setModel: setPicked,
        modelNames,
        setup,
        shown,
        hasKey: key !== null,
      }}
    >
      <SectionCard label="Connect an app">{children}</SectionCard>
    </ConnectState>
  );
}

export function ConnectAppHeading() {
  const { hasKey } = useConnect();
  return (
    <SectionHeading
      note={`Filled in with your address${hasKey ? ", key" : ""} and model.`}
    >
      Connect an app
    </SectionHeading>
  );
}

export function ConnectAppTabs() {
  const { app, setApp } = useConnect();
  return (
    <Tabs
      value={app}
      onValueChange={(value) => {
        if (isClientApp(value)) setApp(value);
      }}
    >
      <TabsList aria-label="App" className="h-auto flex-wrap justify-start">
        {CLIENT_APPS.map((value) => (
          <TabsTrigger key={value} value={value} className="px-3">
            {CLIENT_LABELS[value]}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

export function ConnectAppSteps() {
  const { shown } = useConnect();
  return (
    <ol className="m-0 flex list-decimal flex-col gap-1 pl-5 text-[13px] leading-relaxed marker:text-muted-foreground">
      {shown.steps.map((step) => (
        <li key={step}>{step}</li>
      ))}
    </ol>
  );
}

export function ConnectAppCode() {
  const { app, setup, shown } = useConnect();
  return (
    <div className="flex flex-col gap-1.5">
      <CodeBlock label={`${CLIENT_LABELS[app]} setup`}>{shown.code}</CodeBlock>
      <div className="flex justify-end">
        <CopyButton
          text={setup.code}
          label={`Copy the ${CLIENT_LABELS[app]} setup`}
        />
      </div>
    </div>
  );
}

export function ConnectAppModel() {
  const { model, setModel, modelNames } = useConnect();
  const items = (modelNames.length > 0 ? modelNames : [model]).map((name) => ({
    value: name,
    label: name,
  }));
  return (
    <div className="flex items-center gap-2 text-muted-foreground text-xs">
      <span id="connect-model-label">Model</span>
      <Select
        value={model}
        items={items}
        disabled={modelNames.length === 0}
        onValueChange={(value) => {
          if (typeof value === "string") setModel(value);
        }}
      >
        <SelectTrigger
          size="sm"
          aria-labelledby="connect-model-label"
          className="max-w-72 font-mono text-xs"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              <span className="font-mono text-xs">{item.label}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {modelNames.length === 0 ? (
        <span>Download a model and it appears here.</span>
      ) : null}
    </div>
  );
}
