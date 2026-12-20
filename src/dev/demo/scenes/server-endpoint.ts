import { useLayout } from "@/state/layout";
import { byText, press, type Scene, sleep, waitFor } from "./util";

/** The Endpoint tab with setup steps for the Continue editor extension. */
export const serverEndpoint: Scene = {
  run: async () => {
    const layout = useLayout.getState();
    layout.showSection("server");
    layout.showServerTab("endpoint");
    press(await waitFor(() => byText('[role="tab"]', "Continue")));
    // Show the "Connect an app" card from its top.
    const heading = await waitFor(() => byText("*", "Connect an app"));
    await sleep(1500);
    heading.scrollIntoView({ block: "start" });
  },
};
