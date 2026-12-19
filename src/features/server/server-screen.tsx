import { useEffect, useRef } from "react";
import { AppShellPanel, AppShellToolbar } from "@/features/shell/app-shell";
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
import { ModePanel } from "./mode-panel";
import { ServerActions, ServerAlerts, ServerStatePill } from "./server-header";

/**
 * One page in sections: models, connection, launch options, then the log.
 * The log's selected line opens in the inspector on the right.
 */
export function ServerScreen() {
  const tab = useLayout((s) => s.serverTab);
  const showServerTab = useLayout((s) => s.showServerTab);
  const models = useRef<HTMLDivElement>(null);
  const connection = useRef<HTMLDivElement>(null);
  const launch = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLElement>(null);

  // Other screens and shortcuts ask for a part of the page through the layout
  // store (Ctrl J asks for the log); go there, then clear the request so the
  // same one can be made again.
  useEffect(() => {
    if (tab === "logs") {
      log.current?.scrollIntoView({ block: "start" });
      log.current
        ?.querySelector<HTMLElement>('[role="listbox"]')
        ?.focus({ preventScroll: true });
    } else if (tab === "endpoint") {
      connection.current?.scrollIntoView({ block: "start" });
    } else if (tab === "flags") {
      launch.current?.scrollIntoView({ block: "start" });
      launch.current?.querySelector<HTMLElement>("input")?.focus();
    } else {
      return;
    }
    showServerTab("overview");
  }, [tab, showServerTab]);

  return (
    <LogInspector className="contents">
      <AppShellPanel label="Server">
        <AppShellToolbar title="Server" note={<ServerStatePill />}>
          <ServerActions />
        </AppShellToolbar>
        <ServerAlerts />
        <div className="@container min-h-0 flex-1 overflow-y-auto px-6 pb-6">
          <div className="grid grid-cols-1 gap-x-5 gap-y-6 pt-1 @2xl:grid-cols-2 @3xl:grid-cols-3">
            <div ref={models} className="min-w-0">
              <ModePanel />
            </div>
            <div ref={connection} className="min-w-0">
              <EndpointPanel />
            </div>
            <div
              ref={launch}
              className="min-w-0 @2xl:col-span-2 @3xl:col-span-1"
            >
              <FlagsPanel />
            </div>
          </div>
          <section
            ref={log}
            aria-label="Log"
            className="mt-6 flex scroll-mt-2 flex-col gap-2 border-t pt-3"
          >
            <LogInspectorBar>
              <h2 className="mr-1.5 font-semibold text-[15px]">Log</h2>
              <LogInspectorSearch />
              <LogInspectorLevels />
              <LogInspectorSources />
              <LogInspectorCount />
              <LogInspectorFollow />
              <LogInspectorExport />
            </LogInspectorBar>
            <LogInspectorTimeline />
            <div className="flex h-80 min-h-0">
              <LogInspectorLines />
            </div>
          </section>
        </div>
      </AppShellPanel>
      <LogInspectorDetail />
    </LogInspector>
  );
}
