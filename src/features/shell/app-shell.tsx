import {
  CompassIcon,
  HouseIcon,
  type LucideIcon,
  MoonIcon,
  PackageIcon,
  SlidersHorizontalIcon,
  SunIcon,
} from "lucide-react";
import { createContext, type ReactNode, use, useEffect } from "react";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { resolveMode, toggledMode } from "@/domain/appearance";
import type { Section } from "@/domain/sections";
import { formatShortcut, matchShortcut, SHORTCUTS } from "@/domain/shortcuts";
import { applyAppearance } from "@/lib/apply-appearance";
import { isMac } from "@/lib/platform";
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

const NAV: { section: Section; label: string; icon: LucideIcon }[] = [
  { section: "home", label: "Home", icon: HouseIcon },
  { section: "models", label: "Models", icon: PackageIcon },
  { section: "discover", label: "Discover", icon: CompassIcon },
  { section: "settings", label: "Settings", icon: SlidersHorizontalIcon },
];

/**
 * Owns navigation, appearance and the global shortcuts. The caller arranges
 * the rail, the screen and the server dock inside it.
 */
export function AppShell({ children }: { children: ReactNode }) {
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
      if (action.kind === "go") {
        useLayout.getState().showSection(action.section);
        return;
      }
      // Read the latest mode here so the listener is bound once.
      const { mode: current, setMode: set } = useAppearance.getState();
      const prefersDark = window.matchMedia(
        "(prefers-color-scheme: dark)",
      ).matches;
      set(toggledMode(resolveMode(current, prefersDark)));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <AppShellContext value={{ section, showSection, shownMode, toggleMode }}>
      <TooltipProvider delay={400}>
        <div className="flex h-screen overflow-hidden bg-background text-foreground">
          {children}
        </div>
      </TooltipProvider>
    </AppShellContext>
  );
}

function DockyardMark() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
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

function RailButton({
  label,
  shortcut,
  current,
  onClick,
  children,
}: {
  label: string;
  shortcut: readonly string[];
  current?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        onClick={onClick}
        aria-label={label}
        aria-current={current ? "page" : undefined}
        className="flex size-10 items-center justify-center rounded-[10px] text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent-text"
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="right">
        {label}
        <Kbd>{formatShortcut(shortcut, isMac)}</Kbd>
      </TooltipContent>
    </Tooltip>
  );
}

export function AppShellRail() {
  const { section, showSection, shownMode, toggleMode } = useAppShell();
  const modeLabel =
    shownMode === "dark" ? "Switch to light mode" : "Switch to dark mode";
  return (
    <nav
      aria-label="Sections"
      className="flex w-[60px] shrink-0 flex-col items-center gap-1.5 border-r bg-rail py-3.5"
    >
      <div className="mb-3.5">
        <DockyardMark />
      </div>
      {NAV.map((item) => (
        <RailButton
          key={item.section}
          label={item.label}
          shortcut={SHORTCUTS[item.section]}
          current={item.section === section}
          onClick={() => showSection(item.section)}
        >
          <item.icon className="size-5" strokeWidth={1.7} />
        </RailButton>
      ))}
      <div className="flex-1" />
      <RailButton
        label={modeLabel}
        shortcut={SHORTCUTS.toggleMode}
        onClick={toggleMode}
      >
        {shownMode === "dark" ? (
          <SunIcon className="size-[19px]" strokeWidth={1.7} />
        ) : (
          <MoonIcon className="size-[19px]" strokeWidth={1.7} />
        )}
      </RailButton>
    </nav>
  );
}

/** The screen area beside the rail, with an optional dock along its bottom. */
export function AppShellMain({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-w-0 flex-1 flex-col">{children}</div>
  );
}

export function AppShellScreen({ children }: { children: ReactNode }) {
  return <div className="flex min-h-0 flex-1">{children}</div>;
}
