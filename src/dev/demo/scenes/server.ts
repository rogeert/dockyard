import { useLayout } from "@/state/layout";
import type { Scene } from "./util";

/** The Requests tab: speeds and timings of what apps asked for. */
export const server: Scene = {
  run: () => {
    const layout = useLayout.getState();
    layout.showSection("server");
    layout.showServerTab("requests");
  },
};
