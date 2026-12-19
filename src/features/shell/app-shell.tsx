import {
  CopyIcon,
  DownloadIcon,
  MinusIcon,
  SettingsIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import { createContext, type ReactNode, use, useEffect, useState } from "react";
import { Shortcut } from "@/components/shortcut";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { resolveMode, toggledMode } from "@/domain/appearance";
import { SECTION_TITLES, type Section } from "@/domain/sections";
import { matchShortcut, SHORTCUTS } from "@/domain/shortcuts";
import { applyAppearance } from "@/lib/apply-appearance";
import { isMac } from "@/lib/platform";
import {
  closeWindow,
  hasNativeWindow,
  minimizeWindow,
  toggleMaximizeWindow,
  watchMaximized,
} from "@/lib/tauri/window";
import { useSystemDark } from "@/lib/use-system-dark";
import { useAppearance } from "@/state/appearance";
import { useLayout } from "@/state/layout";

type AppShellContextValue = {
  section: Section;
  showSection: (section: Section) => void;
  shownMode: "light" | "dark";
  toggleMode: () => void;
};

const AppShellContext = createContext<AppShellContextValue | null>(null);

export function useAppShell(): AppShellContextValue {
  const context = use(AppShellContext);
  if (!context) throw new Error("AppShell parts must be inside <AppShell>.");
  return context;
}

/** The tabs in the middle of the title bar. */
export const TABS: Section[] = ["library", "discover", "server"];

export type ShellCommand = "start" | "stop" | "palette";

/**
 * Owns navigation, appearance and the global shortcuts. The caller arranges
 * the title bar, the page with its inspector, and the dock inside it.
 * `onCommand` receives the shortcuts that need hooks the shell does not own.
 */
export function AppShell({
  children,
  onCommand,
}: {
  children: ReactNode;
  onCommand?: (command: ShellCommand) => void;
}) {
  const section = useLayout((s) => s.section);
  const showSection = useLayout((s) => s.showSection);
  const mode = useAppearance((s) => s.mode);
  const accent = useAppearance((s) => s.accent);
  const setMode = useAppearance((s) => s.setMode);
  const shownMode = resolveMode(mode, useSystemDark());
  const toggleMode = () => setMode(toggledMode(shownMode));

  useEffect(() => {
    applyAppearance(shownMode, accent);
  }, [shownMode, accent]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = matchShortcut(event, isMac);
      if (!action) return;
      event.preventDefault();
      switch (action.kind) {
        case "go":
          useLayout.getState().showSection(action.section);
          return;
        case "logs":
          useLayout.getState().showLogs();
          return;
        case "startServer":
          onCommand?.("start");
          return;
        case "stopServer":
          onCommand?.("stop");
          return;
        case "palette":
          onCommand?.("palette");
          return;
        case "toggleMode": {
          // Read the latest mode here so the listener is bound once.
          const { mode: current, setMode: set } = useAppearance.getState();
          const prefersDark = window.matchMedia(
            "(prefers-color-scheme: dark)",
          ).matches;
          set(toggledMode(resolveMode(current, prefersDark)));
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCommand]);

  return (
    <AppShellContext value={{ section, showSection, shownMode, toggleMode }}>
      <TooltipProvider delay={400}>
        <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
          {children}
        </div>
      </TooltipProvider>
    </AppShellContext>
  );
}

/** The mark: a play button in a rounded tile, in the accent. */
export function DockyardMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className={`size-[18px] ${className ?? ""}`}
    >
      <rect
        x="1"
        y="1"
        width="18"
        height="18"
        rx="5"
        className="fill-primary"
      />
      <path d="M8 6.5v7l5.5-3.5z" className="fill-primary-foreground" />
    </svg>
  );
}

/**
 * Replaces the native title bar: the mark on the left, the page tabs in the
 * middle, Downloads and Settings on the right. Empty areas drag the window
 * and a double click maximises it. macOS keeps its own traffic lights.
 */
export function AppShellTitleBar({ downloads }: { downloads: number }) {
  const { section, showSection } = useAppShell();
  return (
    <header
      data-tauri-drag-region
      className="flex h-10 shrink-0 select-none items-center border-b bg-background"
    >
      <div
        data-tauri-drag-region
        className={`flex w-[300px] items-center gap-[9px] ${isMac ? "pl-[80px]" : "pl-3.5"}`}
      >
        <DockyardMark className="pointer-events-none" />
        <span className="pointer-events-none font-bold">Dockyard</span>
      </div>
      <nav
        aria-label="Pages"
        data-tauri-drag-region
        className="flex flex-1 justify-center gap-0.5"
      >
        {TABS.map((tab) => (
          <Tooltip key={tab}>
            <TooltipTrigger
              onClick={() => showSection(tab)}
              aria-current={section === tab ? "page" : undefined}
              className="rounded-[7px] px-3.5 py-1.5 font-medium text-foreground-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-rail aria-[current=page]:font-semibold aria-[current=page]:text-foreground"
            >
              {SECTION_TITLES[tab]}
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {SECTION_TITLES[tab]}
              <Shortcut keys={SHORTCUTS[tab]} />
            </TooltipContent>
          </Tooltip>
        ))}
      </nav>
      <div
        data-tauri-drag-region
        className="flex w-[300px] items-center justify-end"
      >
        <button
          type="button"
          onClick={() => showSection("downloads")}
          aria-current={section === "downloads" ? "page" : undefined}
          className="inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2 font-medium text-foreground-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-rail aria-[current=page]:text-foreground"
        >
          <DownloadIcon className="size-4" strokeWidth={1.7} />
          Downloads
          {downloads > 0 ? (
            <span className="tabular-nums">{downloads}</span>
          ) : null}
        </button>
        <Tooltip>
          <TooltipTrigger
            onClick={() => showSection("settings")}
            aria-label="Settings"
            aria-current={section === "settings" ? "page" : undefined}
            className="flex h-10 w-11 items-center justify-center text-foreground-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:text-primary"
          >
            <SettingsIcon className="size-4" strokeWidth={1.7} />
          </TooltipTrigger>
          <TooltipContent side="bottom">
            Settings
            <Shortcut keys={SHORTCUTS.settings} />
          </TooltipContent>
        </Tooltip>
        {isMac || !hasNativeWindow ? (
          <span className="w-2" />
        ) : (
          <>
            <span className="mx-0.5 h-4 w-px bg-border" />
            <WindowControls />
          </>
        )}
      </div>
    </header>
  );
}

function WindowControls() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => watchMaximized(setMaximized), []);
  const button =
    "flex h-10 w-11 items-center justify-center text-foreground-2 outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:bg-accent";
  return (
    <div className="flex h-full">
      <button
        type="button"
        aria-label="Minimise"
        className={button}
        onClick={() => minimizeWindow()}
      >
        <MinusIcon className="size-3.5" strokeWidth={1.4} />
      </button>
      <button
        type="button"
        aria-label={maximized ? "Restore" : "Maximise"}
        className={button}
        onClick={() => toggleMaximizeWindow()}
      >
        {maximized ? (
          <CopyIcon className="size-3 -scale-x-100" strokeWidth={1.4} />
        ) : (
          <SquareIcon className="size-3" strokeWidth={1.4} />
        )}
      </button>
      <Tooltip>
        <TooltipTrigger
          aria-label="Close to the tray"
          className={`${button} hover:bg-window-close hover:text-white focus-visible:bg-window-close focus-visible:text-white`}
          onClick={() => closeWindow()}
        >
          <XIcon className="size-3.5" strokeWidth={1.4} />
        </TooltipTrigger>
        <TooltipContent side="bottom">
          Dockyard keeps running in the tray
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

/** Where the page goes: between the title bar and the dock. */
export function AppShellMain({ children }: { children: ReactNode }) {
  return <main className="flex min-h-0 flex-1">{children}</main>;
}

/** The page's own area, beside an optional inspector. */
export function AppShellPanel({
  children,
  className,
  label,
}: {
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  return (
    <section
      aria-label={label}
      className={`flex min-h-0 min-w-0 flex-col ${className ?? "flex-1"}`}
    >
      {children}
    </section>
  );
}

/**
 * The inspector on the right: details of whatever is selected on the page,
 * on its own slightly different surface.
 */
export function AppShellInspector({
  children,
  label,
}: {
  children: ReactNode;
  label: string;
}) {
  return (
    <aside
      aria-label={label}
      className="flex w-[340px] shrink-0 flex-col gap-3.5 overflow-y-auto border-l bg-pane px-5 py-[18px]"
    >
      {children}
    </aside>
  );
}

/**
 * A page's header row: the title, an optional muted line, and actions on
 * the right.
 */
export function AppShellToolbar({
  title,
  note,
  children,
}: {
  title: ReactNode;
  note?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-6 pt-5 pb-3">
      <h1 className="font-bold text-[22px] tracking-tight">{title}</h1>
      {note ? (
        <span className="truncate text-muted-foreground">{note}</span>
      ) : null}
      <span className="ml-auto" />
      {children}
    </div>
  );
}
