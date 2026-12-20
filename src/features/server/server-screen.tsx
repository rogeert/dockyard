import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  SERVER_TAB_LABELS,
  SERVER_TABS,
  type ServerTab,
} from "@/domain/sections";
import { AppShellPanel } from "@/features/shell/app-shell";
import { useLayout } from "@/state/layout";
import { EndpointPanel } from "./endpoint-panel";
import { FlagGroup } from "./flag-group";
import {
  FlagsAdvanced,
  FlagsContext,
  FlagsFlashAttention,
  FlagsGpuLayers,
  FlagsIntro,
  FlagsPanel,
  FlagsParallel,
  FlagsSaveBar,
  FlagsThreads,
} from "./flags-panel";
import {
  LogInspector,
  LogInspectorDetail,
  LogInspectorFooter,
  LogInspectorLevels,
  LogInspectorLines,
  LogInspectorSearch,
  LogInspectorSources,
  LogInspectorTimeline,
} from "./log-inspector";
import { LogSidePanel } from "./log-side-panel";
import { ModePanel } from "./mode-panel";
import {
  RequestsFilter,
  RequestsPanel,
  RequestsSummary,
  RequestsTable,
} from "./requests-panel";
import { ServerHeader } from "./server-header";

function isServerTab(value: unknown): value is ServerTab {
  return SERVER_TABS.some((tab) => tab === value);
}

const triggerClass =
  "h-9 flex-none rounded-none px-3.5 text-[13px] after:bottom-0 after:h-0.5 after:bg-primary group-data-horizontal/tabs:after:bottom-0 group-data-[variant=line]/tabs-list:data-active:text-foreground";

export function ServerScreen() {
  const tab = useLayout((s) => s.serverTab);
  const showServerTab = useLayout((s) => s.showServerTab);
  return (
    <>
      <AppShellPanel label="Server">
        <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-7 py-6">
          <ServerHeader />
          <Tabs
            value={tab}
            onValueChange={(value) => {
              if (isServerTab(value)) showServerTab(value);
            }}
            className="min-h-0 flex-1 gap-3.5"
          >
            <TabsList
              variant="line"
              aria-label="Server sections"
              className="h-9 w-full justify-start gap-1 rounded-none border-b p-0"
            >
              {SERVER_TABS.map((value) => (
                <TabsTrigger key={value} value={value} className={triggerClass}>
                  {SERVER_TAB_LABELS[value]}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="overview">
              <ModePanel />
            </TabsContent>
            <TabsContent value="requests">
              <RequestsPanel>
                <RequestsSummary />
                <RequestsTable>
                  <RequestsFilter />
                </RequestsTable>
              </RequestsPanel>
            </TabsContent>
            <TabsContent value="endpoint">
              <EndpointPanel />
            </TabsContent>
            <TabsContent value="flags">
              <FlagsPanel>
                <FlagsIntro />
                <FlagGroup title="Memory">
                  <FlagsContext />
                  <FlagsGpuLayers />
                </FlagGroup>
                <FlagGroup title="Speed">
                  <FlagsParallel />
                  <FlagsThreads />
                  <FlagsFlashAttention />
                </FlagGroup>
                <FlagsAdvanced />
                <FlagsSaveBar />
              </FlagsPanel>
            </TabsContent>
            <TabsContent value="logs" className="flex min-h-[560px] flex-col">
              <LogInspector className="flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <LogInspectorSearch />
                  <LogInspectorLevels />
                </div>
                <LogInspectorSources />
                <LogInspectorTimeline />
                <div className="flex min-h-0 flex-1 gap-3">
                  <LogInspectorLines />
                  <LogInspectorDetail />
                </div>
                <LogInspectorFooter />
              </LogInspector>
            </TabsContent>
          </Tabs>
        </div>
      </AppShellPanel>
      {tab === "logs" ? null : <LogSidePanel />}
    </>
  );
}
