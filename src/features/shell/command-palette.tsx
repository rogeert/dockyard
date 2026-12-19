import {
  CopyIcon,
  FileTextIcon,
  LayersIcon,
  MoonIcon,
  PlayIcon,
  SquareIcon,
} from "lucide-react";
import { useServerControl } from "@/components/server-controls";
import { Shortcut } from "@/components/shortcut";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { modelTitle } from "@/domain/models";
import { SECTION_TITLES } from "@/domain/sections";
import { endpointUrl } from "@/domain/settings";
import { SHORTCUTS } from "@/domain/shortcuts";
import { useModelScan } from "@/queries/models";
import { useSettings } from "@/queries/settings";
import { useLayout } from "@/state/layout";
import { NAV, useAppShell } from "./app-shell";

/**
 * Ctrl K: go to a page, open an installed model, or run an action, by
 * typing a few letters.
 */
export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { showSection, toggleMode } = useAppShell();
  const scan = useModelScan();
  const settings = useSettings();
  const control = useServerControl();
  const { status } = control;
  const run = (action: () => void) => () => {
    onOpenChange(false);
    action();
  };
  const endpoint =
    status.state === "stopped"
      ? settings.data
        ? endpointUrl(settings.data.server)
        : null
      : endpointUrl(status.model);
  const canStop = status.state === "running" || status.state === "starting";
  const canStart =
    (status.state === "stopped" || status.state === "crashed") &&
    control.blocker === null;

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Go to"
      description="Go to a page, a model or an action"
    >
      <CommandInput placeholder="Go to page, model or action" />
      <CommandList>
        <CommandEmpty>Nothing matches.</CommandEmpty>
        <CommandGroup heading="Actions">
          {canStart ? (
            <CommandItem onSelect={run(control.start)}>
              <PlayIcon />
              Start the server
              <Shortcut keys={SHORTCUTS.startServer} className="ml-auto" />
            </CommandItem>
          ) : null}
          {canStop ? (
            <CommandItem onSelect={run(control.stop)}>
              <SquareIcon />
              Stop the server
              <Shortcut keys={SHORTCUTS.stopServer} className="ml-auto" />
            </CommandItem>
          ) : null}
          <CommandItem onSelect={run(() => useLayout.getState().showLogs())}>
            <FileTextIcon />
            Open the server logs
            <Shortcut keys={SHORTCUTS.logs} className="ml-auto" />
          </CommandItem>
          {endpoint ? (
            <CommandItem
              onSelect={run(() => {
                navigator.clipboard.writeText(endpoint).catch(() => {});
              })}
            >
              <CopyIcon />
              Copy the endpoint
              <span className="ml-auto font-mono text-muted-foreground text-xs">
                {endpoint}
              </span>
            </CommandItem>
          ) : null}
          <CommandItem onSelect={run(toggleMode)}>
            <MoonIcon />
            Switch light or dark
            <Shortcut keys={SHORTCUTS.toggleMode} className="ml-auto" />
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Pages">
          {NAV.map((item) => (
            <CommandItem
              key={item.section}
              onSelect={run(() => showSection(item.section))}
            >
              <item.icon />
              {SECTION_TITLES[item.section]}
              <Shortcut keys={SHORTCUTS[item.section]} className="ml-auto" />
            </CommandItem>
          ))}
        </CommandGroup>
        {scan.data && scan.data.models.length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Models">
              {scan.data.models.map((model) => (
                <CommandItem
                  key={model.id}
                  value={`${modelTitle(model)} ${model.stem}`}
                  onSelect={run(() => useLayout.getState().showModel(model.id))}
                >
                  <LayersIcon />
                  {modelTitle(model)}
                  <span className="ml-auto font-mono text-muted-foreground text-xs">
                    {model.stem}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}
      </CommandList>
    </CommandDialog>
  );
}
