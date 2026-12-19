import {
  CompassIcon,
  CopyIcon,
  DownloadIcon,
  HouseIcon,
  LayersIcon,
  type LucideIcon,
  MinusIcon,
  SearchIcon,
  ServerIcon,
  SlidersHorizontalIcon,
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

export type NavItem = {
  section: Section;
  icon: LucideIcon;
};

export const NAV: NavItem[] = [
  { section: "home", icon: HouseIcon },
  { section: "models", icon: LayersIcon },
  { section: "discover", icon: CompassIcon },
  { section: "downloads", icon: DownloadIcon },
  { section: "server", icon: ServerIcon },
  { section: "settings", icon: SlidersHorizontalIcon },
];

export type ShellCommand = "start" | "stop" | "palette";

/**
 * Owns navigation, appearance and the global shortcuts. The caller arranges
 * the title bar, the sidebar and the page inside it. `onCommand` receives
 * the shortcuts that need hooks the shell does not own.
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

export function DockyardMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={`size-4 fill-none stroke-primary ${className ?? ""}`}
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="1.5" y="1.5" width="13" height="13" rx="3.5" />
      <path d="M4.5 9.5h7M5.5 9.5l1-3h3l1 3M6 12h4" />
    </svg>
  );
}

/**
 * Replaces the native title bar: the mark, where you are, and the command
 * field in the middle. Empty areas drag the window and a double click
 * maximises it. macOS keeps its own traffic-light buttons on the left.
 */
export function AppShellTitleBar({
  onOpenPalette,
}: {
  onOpenPalette: () => void;
}) {
  const { section } = useAppShell();
  return (
    <header
      data-tauri-drag-region
      className={`relative flex h-9 shrink-0 select-none items-center border-b ${
        isMac ? "pl-[80px]" : "pl-3.5"
      }`}
    >
      <span className="pointer-events-none flex items-center gap-2.5">
        <DockyardMark />
        <span className="font-semibold">Dockyard</span>
        <span className="text-muted-foreground">/</span>
        <span className="text-foreground-2">{SECTION_TITLES[section]}</span>
      </span>
      <div data-tauri-drag-region className="h-full flex-1" />
      <button
        type="button"
        onClick={onOpenPalette}
        aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}
        className="absolute left-1/2 flex h-6 w-[340px] -translate-x-1/2 items-center gap-2 rounded-md border bg-pane pr-1 pl-2.5 text-muted-foreground outline-none hover:border-line-strong focus-visible:ring-2 focus-visible:ring-ring"
      >
        <SearchIcon className="size-[13px]" strokeWidth={1.5} />
        <span className="text-xs">Go to page, model or action</span>
        <Shortcut keys={SHORTCUTS.palette} className="ml-auto" />
      </button>
      {isMac || !hasNativeWindow ? null : <WindowControls />}
    </header>
  );
}

function WindowControls() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => watchMaximized(setMaximized), []);
  const button =
    "flex h-full w-[46px] items-center justify-center text-foreground-2 outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:bg-accent";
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

/** The row under the title bar: the sidebar and the page. */
export function AppShellBody({ children }: { children: ReactNode }) {
  return <div className="flex min-h-0 flex-1">{children}</div>;
}

/** The sidebar: navigation on top, then whatever the caller adds. */
export function AppShellSidebar({ children }: { children: ReactNode }) {
  return (
    <nav
      aria-label="Sections"
      className="flex w-[220px] shrink-0 flex-col gap-0.5 overflow-hidden border-r px-2.5 py-3"
    >
      {children}
    </nav>
  );
}

/** One navigation row, with its shortcut chip, or a count when given. */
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
    <button
      type="button"
      onClick={() => showSection(item.section)}
      aria-current={current ? "page" : undefined}
      className="flex h-[30px] w-full shrink-0 items-center gap-2.5 rounded-md pr-2 pl-2.5 text-left font-medium text-foreground-2 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-rail aria-[current=page]:text-foreground"
    >
      <item.icon className="size-4" strokeWidth={1.5} />
      <span className="flex-1">{SECTION_TITLES[item.section]}</span>
      {count ? (
        <span className="inline-flex h-[18px] items-center rounded-full bg-accent-soft px-[7px] font-medium text-[11.5px] text-accent-text tabular-nums">
          {count}
        </span>
      ) : (
        <Shortcut
          keys={SHORTCUTS[item.section]}
          className="border-0 bg-transparent"
        />
      )}
    </button>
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
    <div className="mx-2.5 mt-[18px] mb-1.5 flex justify-between text-muted-foreground text-xs">
      <span>{children}</span>
      {note ? <span>{note}</span> : null}
    </div>
  );
}

/** Where the page goes, beside the sidebar. */
export function AppShellMain({ children }: { children: ReactNode }) {
  return (
    <main className="relative flex min-w-0 flex-1 flex-col">{children}</main>
  );
}

/** One page: its toolbar row, then its content. */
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
 * A page's toolbar: the title, an optional muted line beside it, and the
 * page's actions on the right.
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
    <div className="flex h-12 shrink-0 items-center gap-2.5 border-b px-5">
      <h1 className="font-semibold text-[15px]">{title}</h1>
      {note ? (
        <span className="truncate text-muted-foreground text-xs">{note}</span>
      ) : null}
      <span className="ml-auto" />
      {children}
    </div>
  );
}
