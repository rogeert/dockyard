import { AppShellPanel } from "@/features/shell/app-shell";
import {
  DownloadsCard,
  DownloadsEmpty,
  DownloadsFootnote,
  DownloadsList,
  DownloadsToolbar,
} from "./downloads-list";

export function DownloadsScreen() {
  return (
    <AppShellPanel label="Downloads">
      <DownloadsList>
        <DownloadsToolbar />
        <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-auto px-5 py-[18px]">
          <DownloadsCard />
          <DownloadsFootnote />
          <DownloadsEmpty />
        </div>
      </DownloadsList>
    </AppShellPanel>
  );
}
