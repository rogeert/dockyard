import { type ReactNode, useMemo } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SERVER_TABS, type ServerTab } from "@/domain/sections";
import { AppShellPanel } from "@/features/shell/app-shell";
import { useParsedLogs } from "@/lib/use-parsed-logs";
import { useLayout } from "@/state/layout";
import { EndpointPanel } from "./endpoint-panel";
import { FlagsPanel } from "./flags-panel";
import {
  LogInspector,
  LogInspectorBar,
  LogInspectorCount,
  LogInspectorDetail,
  LogInspectorExport,
  LogInspectorFollow,
  LogInspectorLevels,
  LogInspectorLines,
  LogInspectorSearch,
  LogInspectorSources,
  LogInspectorTimeline,
} from "./log-inspector";
import { RecentOutput } from "./log-side-panel";
import { ModePanel } from "./mode-panel";
import { ServerActions, ServerAlerts, ServerStatePill } from "./server-header";

function isServerTab(value: unknown): value is ServerTab {
  return SERVER_TABS.some((tab) => tab === value);
}

// The tab keys keep their old names; only the words on them follow the design.
const TAB_LABELS: Record<ServerTab, string> = {
  overview: "Overview",
  endpoint: "Connection",
  flags: "Launch flags",
  logs: "Logs",
};

const triggerClass =
  "h-full flex-none rounded-none px-0 font-medium text-[13px] text-foreground-2 after:bottom-0 after:h-0.5 after:bg-primary group-data-horizontal/tabs:after:bottom-0 group-data-[variant=line]/tabs-list:data-active:text-foreground";

function ErrorCount() {
  const lines = useParsedLogs();
  const errors = useMemo(
    () => lines.filter((line) => line.level === "error").length,
    [lines],
  );
  if (errors === 0) return null;
  return (
    <span className="ml-1.5 inline-flex h-[17px] items-center rounded-full bg-destructive-soft px-1.5 font-medium text-[11.5px] text-destructive tabular-nums">
      <span className="sr-only">Errors: </span>
      {errors.toLocaleString("en")}
    </span>
  );
}

/** A tab's page: scrolls on its own, with the recent output docked below. */
function Page({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
        <div className="mx-auto w-full max-w-4xl">{children}</div>
      </div>
      <RecentOutput />
    </>
  );
}

export function ServerScreen() {
  const tab = useLayout((s) => s.serverTab);
  const showServerTab = useLayout((s) => s.showServerTab);
  return (
    <AppShellPanel label="Server">
      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (isServerTab(value)) showServerTab(value);
        }}
        className="min-h-0 flex-1 gap-0"
      >
        <div className="flex h-12 shrink-0 items-stretch gap-2.5 border-b px-5">
          <div className="flex items-center gap-2.5">
            <h1 className="font-semibold text-[15px]">Server</h1>
            <ServerStatePill />
          </div>
          <TabsList
            variant="line"
            aria-label="Server sections"
            className="ml-5 h-full gap-[18px] rounded-none p-0"
          >
            {SERVER_TABS.map((value) => (
              <TabsTrigger key={value} value={value} className={triggerClass}>
                {TAB_LABELS[value]}
                {value === "logs" ? <ErrorCount /> : null}
              </TabsTrigger>
            ))}
          </TabsList>
          <div className="ml-auto flex items-center gap-2">
            <ServerActions />
          </div>
        </div>
        <ServerAlerts />
        <TabsContent value="overview" className="flex min-h-0 flex-col">
          <Page>
            <ModePanel />
          </Page>
        </TabsContent>
        <TabsContent value="endpoint" className="flex min-h-0 flex-col">
          <Page>
            <EndpointPanel />
          </Page>
        </TabsContent>
        <TabsContent value="flags" className="flex min-h-0 flex-col">
          <Page>
            <FlagsPanel />
          </Page>
        </TabsContent>
        <TabsContent value="logs" className="flex min-h-0 flex-col">
          <LogInspector>
            <LogInspectorBar>
              <LogInspectorSearch />
              <LogInspectorLevels />
              <LogInspectorSources />
              <LogInspectorCount />
              <LogInspectorFollow />
              <LogInspectorExport />
            </LogInspectorBar>
            <LogInspectorTimeline />
            <div className="flex min-h-0 flex-1">
              <LogInspectorLines />
              <LogInspectorDetail />
            </div>
          </LogInspector>
        </TabsContent>
      </Tabs>
    </AppShellPanel>
  );
}
