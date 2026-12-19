import { AppShellPanel } from "@/features/shell/app-shell";
import {
  DownloadsCard,
  DownloadsEmpty,
  DownloadsFootnote,
  DownloadsHeader,
  DownloadsList,
} from "./downloads-list";

export function DownloadsScreen() {
  return (
    <AppShellPanel label="Downloads">
      <DownloadsList>
        <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-auto px-7 py-6">
          <DownloadsHeader />
          <DownloadsCard />
          <DownloadsFootnote />
          <DownloadsEmpty />
        </div>
      </DownloadsList>
    </AppShellPanel>
  );
}
