import { useLayout } from "@/state/layout";
import { useSettingsNav } from "@/state/settings-nav";
import type { Scene } from "./util";

export const settings: Scene = {
  run: () => {
    useSettingsNav.getState().setPage("general");
    useLayout.getState().showSection("settings");
  },
};
