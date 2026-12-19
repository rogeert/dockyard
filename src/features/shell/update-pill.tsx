import { ArrowUpCircleIcon } from "lucide-react";
import { pendingUpdate } from "@/domain/updates";
import { useLayout } from "@/state/layout";
import { useSettingsNav } from "@/state/settings-nav";
import { useUpdates } from "@/state/updates";

/** Shows in the title bar while a newer Dockyard is waiting; opens About. */
export function TitleBarUpdatePill() {
  const status = useUpdates((s) => s.status);
  const showSection = useLayout((s) => s.showSection);
  const setPage = useSettingsNav((s) => s.setPage);
  const update = pendingUpdate(status);
  if (!update || status.state === "failed") return null;
  return (
    <button
      type="button"
      onClick={() => {
        setPage("about");
        showSection("settings");
      }}
      className="mr-2 inline-flex h-[26px] items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-[11px] font-semibold text-primary-foreground text-xs outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-chrome"
    >
      <ArrowUpCircleIcon className="size-3.5" aria-hidden="true" />
      {status.state === "available"
        ? `Update to ${update.version}`
        : `Updating to ${update.version}`}
    </button>
  );
}
