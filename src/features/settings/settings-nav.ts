import { create } from "zustand";
import type { SettingsPage } from "@/domain/settings-pages";

/** The subpage open in Settings, kept while other screens are visited. */
export const useSettingsNav = create<{
  page: SettingsPage;
  setPage: (page: SettingsPage) => void;
}>()((set) => ({
  page: "appearance",
  setPage: (page) => set({ page }),
}));
