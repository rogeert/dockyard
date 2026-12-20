import { queryClient } from "@/lib/query-client";
import { queryKeys } from "@/queries/keys";
import { useLayout } from "@/state/layout";
import { demoModels, MODELS_DIR } from "../models";
import { type Scene, sleep, waitFor } from "./util";

/**
 * The Models screen throws while drawing, to see the error screen. Data from
 * Rust is parsed, so the broken scan is put straight into the query cache:
 * a model whose files are not a list, which only Models reads.
 */
export const crash: Scene = {
  run: async () => {
    useLayout.getState().showSection("models");
    await waitFor(() => document.querySelector('[role="option"]'));
    await sleep(200);
    queryClient.setQueryData<unknown>(queryKeys.models, {
      root: MODELS_DIR,
      models: demoModels(Date.now()).map((m) => ({ ...m, files: "corrupt" })),
      partials: [],
    });
  },
};
