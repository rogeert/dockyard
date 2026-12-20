import { useLayout } from "@/state/layout";
import type { Scene } from "./util";

export const serverFlags: Scene = {
  run: () => {
    const layout = useLayout.getState();
    layout.showSection("server");
    layout.showServerTab("flags");
  },
};
