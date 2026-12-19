import { isMac } from "@/lib/platform";
import { SettingsCard, SettingsRow } from "./settings-layout";

export const BUILD = isMac
  ? {
      name: "Metal",
      note: "Bundled with Dockyard. Runs on the Apple GPU.",
    }
  : {
      name: "Vulkan",
      note: "Bundled with Dockyard. Works with NVIDIA, AMD and Intel graphics.",
    };

/** Which llama-server build ships; fixed per platform for now. */
export function SettingsEngine() {
  return (
    <SettingsCard title="Engine">
      <SettingsRow
        label={`llama-server, ${BUILD.name} build`}
        description={BUILD.note}
      >
        <span className="rounded-md bg-success-soft px-2 py-[3px] font-semibold text-success text-xs">
          In use
        </span>
      </SettingsRow>
    </SettingsCard>
  );
}
