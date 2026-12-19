import { type KeyboardEvent, useRef } from "react";
import {
  SplitView,
  SplitViewList,
  SplitViewListBody,
} from "@/components/split-view";
import { ACCENT_LABELS } from "@/domain/appearance";
import { formatBytes } from "@/domain/bytes";
import {
  movePage,
  SETTINGS_PAGE_LABELS,
  SETTINGS_PAGES,
  type SettingsPage as SettingsPageId,
} from "@/domain/settings-pages";
import { AppShellPanel } from "@/features/shell/app-shell";
import { useModelScan } from "@/queries/models";
import { useSettings } from "@/queries/settings";
import { useAppearance } from "@/state/appearance";
import { useSystem } from "@/state/system";
import pkg from "../../../package.json";
import { SettingsAbout } from "./settings-about";
import { MODE_NAMES, SettingsAppearance } from "./settings-appearance";
import { BUILD, SettingsEngine } from "./settings-engine";
import { SettingsPage } from "./settings-layout";
import { useSettingsNav } from "./settings-nav";
import { SettingsStorage } from "./settings-storage";

const DESCRIPTIONS: Record<SettingsPageId, string> = {
  appearance: "Changes apply right away.",
  storage: "Where models are kept on this computer.",
  engine: "The program that runs your models.",
  about: "No accounts and no telemetry.",
};

/** The line under each section's name: what it is set to right now. */
function useSectionValues(): Record<SettingsPageId, string> {
  const mode = useAppearance((s) => s.mode);
  const accent = useAppearance((s) => s.accent);
  const settings = useSettings();
  const scan = useModelScan();
  const diskFree = useSystem((s) => s.history.at(-1)?.diskFree ?? null);
  const folder = scan.data?.root ?? settings.data?.modelsDir ?? null;
  const storage = folder
    ? diskFree === null
      ? folder
      : `${folder}, ${formatBytes(diskFree)} free`
    : "Loading…";
  return {
    appearance: `${MODE_NAMES[mode]}, ${ACCENT_LABELS[accent]}`,
    storage,
    engine: `llama-server, ${BUILD.name} build`,
    about: `Dockyard ${pkg.version}`,
  };
}

export function SettingsPanel() {
  const page = useSettingsNav((s) => s.page);
  const setPage = useSettingsNav((s) => s.setPage);
  const values = useSectionValues();
  const list = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent) => {
    const step =
      event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    const target =
      event.key === "Home"
        ? SETTINGS_PAGES[0]
        : event.key === "End"
          ? SETTINGS_PAGES[SETTINGS_PAGES.length - 1]
          : step
            ? movePage(page, step)
            : null;
    if (!target) return;
    event.preventDefault();
    setPage(target);
    list.current
      ?.querySelector<HTMLElement>(`[data-page="${target}"]`)
      ?.focus();
  };

  return (
    <AppShellPanel label="Settings">
      <SplitView>
        <SplitViewList
          label="Settings sections"
          className="w-[268px] border-r bg-background px-3.5 pt-5 pb-4"
        >
          <h1 className="px-3 pb-2.5 font-bold text-[22px] tracking-tight">
            Settings
          </h1>
          <SplitViewListBody>
            <div
              ref={list}
              role="listbox"
              aria-label="Settings pages"
              tabIndex={-1}
              onKeyDown={onKeyDown}
              className="flex flex-col gap-1"
            >
              {SETTINGS_PAGES.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="option"
                  aria-selected={value === page}
                  tabIndex={value === page ? 0 : -1}
                  data-page={value}
                  onClick={() => setPage(value)}
                  className="relative flex flex-col gap-0.5 rounded-lg px-3 py-2 text-left outline-none hover:bg-card focus-visible:ring-2 focus-visible:ring-ring aria-selected:bg-accent-soft aria-selected:shadow-[inset_2px_0_0_var(--primary)]"
                >
                  <span className="font-semibold text-[13.5px]">
                    {SETTINGS_PAGE_LABELS[value]}
                  </span>
                  <span
                    className="truncate text-muted-foreground text-xs"
                    title={values[value]}
                  >
                    {values[value]}
                  </span>
                </button>
              ))}
            </div>
          </SplitViewListBody>
        </SplitViewList>
        <SettingsPage
          title={SETTINGS_PAGE_LABELS[page]}
          description={DESCRIPTIONS[page]}
        >
          {page === "appearance" ? <SettingsAppearance /> : null}
          {page === "storage" ? <SettingsStorage /> : null}
          {page === "engine" ? <SettingsEngine /> : null}
          {page === "about" ? <SettingsAbout /> : null}
        </SettingsPage>
      </SplitView>
    </AppShellPanel>
  );
}
