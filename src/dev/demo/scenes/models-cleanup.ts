import { useLayout } from "@/state/layout";
import { QWEN14 } from "../models";
import { byText, press, type Scene, waitFor } from "./util";

/** The Free up space dialog, listing models not used for 30 days. */
export const modelsCleanup: Scene = {
  run: async () => {
    useLayout.getState().showModel(QWEN14);
    const button = await waitFor(() => byText("button", "Free up space"));
    press(button);
  },
};
