import { DownloadIcon } from "lucide-react";
import { useLayout } from "@/state/layout";
import { useSettingsNav } from "@/state/settings-nav";
import { useUpdates } from "@/state/updates";

/** Only there when a new version is; opens Settings, About. */
export function TitleBarUpdatePill() {
  const isAvailable = useUpdates(({ status }) => status.kind === "available");
  const showSection = useLayout((s) => s.showSection);
  const setPage = useSettingsNav((s) => s.setPage);
  if (!isAvailable) return null;
  return (
    <button
      type="button"
      onClick={() => {
        setPage("about");
        showSection("settings");
      }}
      className="mr-2 inline-flex h-[26px] items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-[11px] font-semibold text-primary-foreground text-xs outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-chrome"
    >
      <DownloadIcon className="size-3.5" aria-hidden="true" />
      Update
    </button>
  );
}
