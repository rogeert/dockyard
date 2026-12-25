import { isMac } from "@/lib/platform";
import { SettingsCard, SettingsRow } from "./settings-layout";

const BUILD = isMac
  ? {
      name: "Metal",
      note: "Bundled with Dockyard. Runs on the Apple GPU",
    }
  : {
      name: "Vulkan",
      note: "Bundled with Dockyard. Works with NVIDIA, AMD and Intel graphics",
    };

/** Which llama-server build ships; fixed per platform for now. */
export function SettingsEngine() {
  return (
    <SettingsCard title="Engine" hideTitle>
      <SettingsRow
        label={`llama-server, ${BUILD.name} build`}
        description={BUILD.note}
      >
        <span className="text-[13px] text-muted-foreground">In use</span>
      </SettingsRow>
    </SettingsCard>
  );
}
