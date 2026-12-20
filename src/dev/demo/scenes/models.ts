import { useLayout } from "@/state/layout";
import { QWEN14 } from "../models";
import { type Scene, sleep, waitFor } from "./util";

/** A model with its own launch settings, shown in the middle of the list. */
export const models: Scene = {
  run: async () => {
    useLayout.getState().showModel(QWEN14);
    const row = await waitFor(() =>
      document.querySelector<HTMLElement>(
        '[role="option"][aria-selected="true"]',
      ),
    );
    await sleep(300);
    row.scrollIntoView({ block: "center" });
  },
};
