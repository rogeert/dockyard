import { type KeyboardEvent, useRef } from "react";
import {
  SplitView,
  SplitViewList,
  SplitViewListBody,
  SplitViewListHeader,
} from "@/components/split-view";
import {
  movePage,
  SETTINGS_PAGE_LABELS,
  SETTINGS_PAGES,
} from "@/domain/settings-pages";
import { useSettingsNav } from "@/state/settings-nav";
import { SettingsAbout } from "./settings-about";
import { SettingsAppearance } from "./settings-appearance";
import { SettingsEngine } from "./settings-engine";
import { SettingsGeneral } from "./settings-general";
import { SettingsPage } from "./settings-layout";
import { SettingsStorage } from "./settings-storage";

export function SettingsPanel() {
  const page = useSettingsNav((s) => s.page);
  const setPage = useSettingsNav((s) => s.setPage);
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
    <SplitView>
      <SplitViewList label="Settings">
        <SplitViewListHeader title="Settings" />
        <SplitViewListBody>
          <div
            ref={list}
            role="listbox"
            aria-label="Settings pages"
            tabIndex={-1}
            onKeyDown={onKeyDown}
            className="flex flex-col gap-0.5 p-2"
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
                className="h-9 rounded-md px-3 text-left font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-selected:bg-accent-soft aria-selected:text-accent-text"
              >
                {SETTINGS_PAGE_LABELS[value]}
              </button>
            ))}
          </div>
        </SplitViewListBody>
      </SplitViewList>
      <SettingsPage title={SETTINGS_PAGE_LABELS[page]}>
        {page === "general" ? <SettingsGeneral /> : null}
        {page === "appearance" ? <SettingsAppearance /> : null}
        {page === "storage" ? <SettingsStorage /> : null}
        {page === "engine" ? <SettingsEngine /> : null}
        {page === "about" ? <SettingsAbout /> : null}
      </SettingsPage>
    </SplitView>
  );
}
