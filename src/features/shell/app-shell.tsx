import {
  CompassIcon,
  CopyIcon,
  DownloadIcon,
  FlaskConicalIcon,
  HouseIcon,
  LayersIcon,
  type LucideIcon,
  MinusIcon,
  MoonIcon,
  ServerIcon,
  SlidersHorizontalIcon,
  SquareIcon,
  SunIcon,
  XIcon,
} from "lucide-react";
import { createContext, type ReactNode, use, useEffect, useState } from "react";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { resolveMode, toggledMode } from "@/domain/appearance";
import type { Section } from "@/domain/sections";
import {
  formatShortcut,
  logsShortcutEffect,
  matchShortcut,
  SHORTCUTS,
} from "@/domain/shortcuts";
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
import { useLogPanel } from "@/state/log-panel";
import pkg from "../../../package.json";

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

export type NavItem = {
  section: Section;
  label: string;
  icon: LucideIcon;
};

export const NAV: NavItem[] = [
  { section: "home", label: "Home", icon: HouseIcon },
  { section: "models", label: "Models", icon: LayersIcon },
  { section: "discover", label: "Discover", icon: CompassIcon },
  { section: "downloads", label: "Downloads", icon: DownloadIcon },
  { section: "server", label: "Server", icon: ServerIcon },
  { section: "playground", label: "Playground", icon: FlaskConicalIcon },
];

/**
 * Owns navigation, appearance and the global shortcuts. The caller arranges
 * the title bar, the sidebar and the page panels inside it.
 * `onServerShortcut` receives Start and Stop, which need the server's hooks.
 */
export function AppShell({
  children,
  onServerShortcut,
}: {
  children: ReactNode;
  onServerShortcut?: (action: "start" | "stop") => void;
}) {
  const section = useLayout((s) => s.section);
  const showSection = useLayout((s) => s.showSection);
  const mode = useAppearance((s) => s.mode);
  const accent = useAppearance((s) => s.accent);
  const palette = useAppearance((s) => s.palette);
  const setMode = useAppearance((s) => s.setMode);
  const shownMode = resolveMode(mode, useSystemDark());
  const toggleMode = () => setMode(toggledMode(shownMode));

  useEffect(() => {
    applyAppearance(shownMode, accent, palette);
  }, [shownMode, accent, palette]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = matchShortcut(event, isMac);
      if (!action) return;
      event.preventDefault();
      switch (action.kind) {
        case "go":
          useLayout.getState().showSection(action.section);
          return;
        case "logs": {
          const { section: at, serverTab, showLogs } = useLayout.getState();
          const effect = logsShortcutEffect(at, serverTab);
          // A narrow window has no room for the panel, so it opens the tab.
          const wide = window.matchMedia("(width >= 900px)").matches;
          if (effect === "toggle-panel" && wide)
            useLogPanel.getState().toggle();
          else if (effect !== "none") showLogs();
          return;
        }
        case "startServer":
          onServerShortcut?.("start");
          return;
        case "stopServer":
          onServerShortcut?.("stop");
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
  }, [onServerShortcut]);

  return (
    <AppShellContext value={{ section, showSection, shownMode, toggleMode }}>
      <TooltipProvider delay={400}>
        <div className="flex h-screen flex-col overflow-hidden bg-chrome text-foreground">
          {children}
        </div>
      </TooltipProvider>
    </AppShellContext>
  );
}

export function DockyardMark({ className }: { className?: string }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 28 28"
      aria-hidden="true"
      className={className}
    >
      <path d="M4 18h20l-3 6H7z" className="fill-primary" />
      <rect
        x="7"
        y="10"
        width="6"
        height="6"
        rx="1"
        className="fill-foreground"
      />
      <rect
        x="15"
        y="10"
        width="6"
        height="6"
        rx="1"
        className="fill-muted-foreground"
      />
      <rect
        x="11"
        y="3"
        width="6"
        height="6"
        rx="1"
        className="fill-muted-foreground"
      />
    </svg>
  );
}

/**
 * Replaces the native title bar. Empty areas drag the window and a double
 * click maximises it. macOS keeps its own traffic-light buttons on the left,
 * so the bar leaves room for them; elsewhere it draws its own controls.
 * Anything passed as children sits on the right, before the controls.
 */
export function AppShellTitleBar({ children }: { children?: ReactNode }) {
  return (
    <header
      data-tauri-drag-region
      className={`flex h-11 shrink-0 select-none items-center gap-2 bg-chrome text-[13px] ${
        isMac ? "pl-20" : "pl-5"
      }`}
    >
      <span className="pointer-events-none flex items-center">
        <DockyardMark />
      </span>
      <span className="pointer-events-none font-medium text-foreground text-sm">
        Dockyard
      </span>
      <span className="pointer-events-none text-muted-foreground text-xs tabular-nums">
        {pkg.version}
      </span>
      <div data-tauri-drag-region className="h-full flex-1" />
      {children}
      {isMac || !hasNativeWindow ? (
        <span className="w-3" />
      ) : (
        <>
          <span className="w-2" />
          <WindowControls />
        </>
      )}
    </header>
  );
}

function WindowControls() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => watchMaximized(setMaximized), []);
  const button =
    "flex h-full w-11 items-center justify-center text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:bg-muted focus-visible:text-foreground";
  return (
    <div className="flex h-full">
      <button
        type="button"
        aria-label="Minimise"
        className={button}
        onClick={() => minimizeWindow()}
      >
        <MinusIcon className="size-4" />
      </button>
      <button
        type="button"
        aria-label={maximized ? "Restore" : "Maximise"}
        className={button}
        onClick={() => toggleMaximizeWindow()}
      >
        {maximized ? (
          <CopyIcon className="size-3.5 -scale-x-100" />
        ) : (
          <SquareIcon className="size-3.5" />
        )}
      </button>
      <Tooltip>
        <TooltipTrigger
          aria-label="Close to the tray"
          className={`${button} hover:bg-window-close hover:text-white focus-visible:bg-window-close focus-visible:text-white`}
          onClick={() => closeWindow()}
        >
          <XIcon className="size-4" />
        </TooltipTrigger>
        <TooltipContent side="bottom">
          Dockyard keeps running in the tray
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

/** The row under the title bar: the sidebar and the page panels. */
export function AppShellBody({ children }: { children: ReactNode }) {
  return <div className="flex min-h-0 flex-1 bg-chrome">{children}</div>;
}

/** The sidebar: a scrolling part, then whatever stays at its foot. */
export function AppShellSidebar({ children }: { children: ReactNode }) {
  return (
    <nav
      aria-label="Sections"
      className="flex w-58 shrink-0 flex-col pt-1 pr-2 pb-2 pl-3 text-secondary-foreground narrow:w-14"
    >
      {children}
    </nav>
  );
}

/** Navigation and live status; it scrolls when the window is short. */
export function AppShellSidebarBody({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1 pt-0.5 pb-2">
      {children}
    </div>
  );
}

const rowClass =
  "group flex h-8 w-full shrink-0 items-center gap-3 rounded-lg px-2 text-left font-medium text-secondary-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-muted aria-[current=page]:text-foreground";

/** Icons stay quiet; the current page's takes the accent. */
const rowIcon =
  "size-4 shrink-0 text-muted-foreground group-aria-[current=page]:text-primary";

/** One navigation row, with its shortcut in a tooltip and an optional count. */
export function AppShellNavRow({
  item,
  count,
}: {
  item: NavItem;
  count?: number;
}) {
  const { section, showSection } = useAppShell();
  const current = item.section === section;
  return (
    <Tooltip>
      <TooltipTrigger
        onClick={() => showSection(item.section)}
        aria-current={current ? "page" : undefined}
        className={rowClass}
      >
        <item.icon className={rowIcon} />
        <span className="flex-1 narrow:sr-only">{item.label}</span>
        {count ? (
          <span className="font-normal text-muted-foreground text-xs tabular-nums narrow:sr-only">
            {count}
          </span>
        ) : null}
      </TooltipTrigger>
      <TooltipContent side="right">
        {item.label}
        <Kbd>{formatShortcut(SHORTCUTS[item.section], isMac)}</Kbd>
      </TooltipContent>
    </Tooltip>
  );
}

/** A small heading inside the sidebar, with an optional note on the right. */
export function AppShellSidebarHeading({
  children,
  note,
}: {
  children: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between px-2 pt-5 pb-2 font-medium text-muted-foreground text-xs">
      <span>{children}</span>
      {note ? <span className="tabular-nums">{note}</span> : null}
    </div>
  );
}

/** Settings and the light or dark toggle, along the sidebar's bottom. */
export function AppShellSidebarFooter() {
  const { section, showSection, shownMode, toggleMode } = useAppShell();
  const modeLabel =
    shownMode === "dark" ? "Switch to light mode" : "Switch to dark mode";
  return (
    <div className="flex items-center gap-1 narrow:flex-col narrow:items-start">
      <Tooltip>
        <TooltipTrigger
          onClick={() => showSection("settings")}
          aria-current={section === "settings" ? "page" : undefined}
          className={`${rowClass} w-auto flex-1 narrow:flex-none`}
        >
          <SlidersHorizontalIcon className={rowIcon} />
          <span className="flex-1 narrow:sr-only">Settings</span>
        </TooltipTrigger>
        <TooltipContent side="right">
          Settings
          <Kbd>{formatShortcut(SHORTCUTS.settings, isMac)}</Kbd>
        </TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          onClick={toggleMode}
          aria-label={modeLabel}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {shownMode === "dark" ? (
            <SunIcon className="size-4" />
          ) : (
            <MoonIcon className="size-4" />
          )}
        </TooltipTrigger>
        <TooltipContent side="right">
          {modeLabel}
          <Kbd>{formatShortcut(SHORTCUTS.toggleMode, isMac)}</Kbd>
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

/** Where the page panels float, inset from the chrome. */
export function AppShellMain({ children }: { children: ReactNode }) {
  return (
    <main className="relative flex min-w-0 flex-1 gap-2 pr-2 pb-2">
      {children}
    </main>
  );
}

/** One floating, rounded page panel. */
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
      className={`flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-background ${className ?? "flex-1"}`}
    >
      {children}
    </section>
  );
}
