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
          if (effect === "toggle-panel") useLogPanel.getState().toggle();
          else if (effect === "open-inspector") showLogs();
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

export function DockyardMark({
  className,
  onChrome = true,
}: {
  className?: string;
  onChrome?: boolean;
}) {
  const strong = onChrome ? "fill-chrome-strong" : "fill-foreground";
  const muted = onChrome ? "fill-chrome-muted" : "fill-muted-foreground";
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 28 28"
      aria-hidden="true"
      className={className}
    >
      <path d="M4 18h20l-3 6H7z" className="fill-primary" />
      <rect x="7" y="10" width="6" height="6" rx="1" className={strong} />
      <rect x="15" y="10" width="6" height="6" rx="1" className={muted} />
      <rect x="11" y="3" width="6" height="6" rx="1" className={muted} />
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
      className={`flex h-12 shrink-0 select-none items-center gap-2 bg-chrome text-[13px] ${
        isMac ? "pl-[80px]" : "pl-[18px]"
      }`}
    >
      <span className="pointer-events-none flex items-center">
        <DockyardMark />
      </span>
      <span className="pointer-events-none font-bold text-chrome-strong">
        Dockyard
      </span>
      <span className="pointer-events-none font-mono text-[11px] text-chrome-muted tabular-nums">
        v{pkg.version}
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
    "flex h-full w-[46px] items-center justify-center text-chrome-muted outline-none transition-colors hover:bg-chrome-raised hover:text-chrome-strong focus-visible:bg-chrome-raised focus-visible:text-chrome-strong";
  return (
    <div className="flex h-full">
      <button
        type="button"
        aria-label="Minimise"
        className={button}
        onClick={() => minimizeWindow()}
      >
        <MinusIcon className="size-4" strokeWidth={1.6} />
      </button>
      <button
        type="button"
        aria-label={maximized ? "Restore" : "Maximise"}
        className={button}
        onClick={() => toggleMaximizeWindow()}
      >
        {maximized ? (
          <CopyIcon className="size-3.5 -scale-x-100" strokeWidth={1.6} />
        ) : (
          <SquareIcon className="size-3.5" strokeWidth={1.6} />
        )}
      </button>
      <Tooltip>
        <TooltipTrigger
          aria-label="Close to the tray"
          className={`${button} hover:bg-window-close hover:text-white focus-visible:bg-window-close focus-visible:text-white`}
          onClick={() => closeWindow()}
        >
          <XIcon className="size-4" strokeWidth={1.6} />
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

/** The dark sidebar: navigation on top, then whatever the caller adds. */
export function AppShellSidebar({ children }: { children: ReactNode }) {
  return (
    <nav
      aria-label="Sections"
      className="flex w-60 shrink-0 flex-col gap-1 overflow-y-auto px-3 pt-2 pb-3 text-sm text-chrome-foreground"
    >
      {children}
    </nav>
  );
}

const rowClass =
  "group flex h-10 w-full shrink-0 items-center gap-3 rounded-lg pr-2.5 pl-1.5 text-left font-medium text-[#d4d4d8] outline-none transition-colors hover:bg-chrome-raised hover:text-white focus-visible:ring-2 focus-visible:ring-primary aria-[current=page]:bg-chrome-raised aria-[current=page]:text-white";

/** The tile behind a navigation icon; tinted with the accent when current. */
const iconTile =
  "flex size-7 shrink-0 items-center justify-center rounded-md bg-chrome-raised-2/60 text-chrome-muted transition-colors group-hover:text-chrome-strong group-aria-[current=page]:bg-primary group-aria-[current=page]:text-primary-foreground";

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
        <span className={iconTile}>
          <item.icon className="size-4" strokeWidth={1.8} />
        </span>
        <span className="flex-1">{item.label}</span>
        {count ? (
          <span className="min-w-6 rounded-full bg-chrome-raised-2 px-2 py-px text-center font-semibold text-[11px] text-chrome-strong tabular-nums">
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
    <div className="flex items-baseline justify-between px-2 pt-5 pb-1.5 font-semibold text-chrome-muted text-xs">
      <span>{children}</span>
      {note ? (
        <span className="font-medium text-[11px] tabular-nums">{note}</span>
      ) : null}
    </div>
  );
}

/** Settings and the light or dark toggle, along the sidebar's bottom. */
export function AppShellSidebarFooter() {
  const { section, showSection, shownMode, toggleMode } = useAppShell();
  const modeLabel =
    shownMode === "dark" ? "Switch to light mode" : "Switch to dark mode";
  return (
    <div className="flex items-center gap-1.5 border-chrome-raised border-t pt-2">
      <Tooltip>
        <TooltipTrigger
          onClick={() => showSection("settings")}
          aria-current={section === "settings" ? "page" : undefined}
          className={`${rowClass} w-auto flex-1`}
        >
          <span className={iconTile}>
            <SlidersHorizontalIcon className="size-4" strokeWidth={1.8} />
          </span>
          <span className="flex-1">Settings</span>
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
          className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-chrome-raised text-[#b4b4ba] outline-none hover:text-white focus-visible:ring-2 focus-visible:ring-primary"
        >
          {shownMode === "dark" ? (
            <SunIcon className="size-4" strokeWidth={1.7} />
          ) : (
            <MoonIcon className="size-4" strokeWidth={1.7} />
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
      className={`flex min-w-0 flex-col overflow-hidden rounded-[14px] bg-background ${className ?? "flex-1"}`}
    >
      {children}
    </section>
  );
}
