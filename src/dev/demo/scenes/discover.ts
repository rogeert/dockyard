import { useLayout } from "@/state/layout";
import { type Scene, typeInto, waitFor } from "./util";

/** Search results for "qwen3", with the first one open. */
export const discover: Scene = {
  run: async () => {
    useLayout.getState().showSection("discover");
    const input = await waitFor(() =>
      document.querySelector<HTMLInputElement>(
        'input[aria-label="Search Hugging Face"]',
      ),
    );
    typeInto(input, "qwen3");
  },
};
