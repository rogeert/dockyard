import { useLayout } from "@/state/layout";
import type { Scene } from "./util";

export const downloads: Scene = {
  run: () => useLayout.getState().showSection("downloads"),
};
