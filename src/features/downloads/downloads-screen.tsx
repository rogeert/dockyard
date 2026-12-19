import { AppShellPanel } from "@/features/shell/app-shell";

export function DownloadsScreen() {
  return (
    <AppShellPanel label="Downloads">
      <div className="px-7 py-6">
        <h1 className="font-extrabold text-3xl tracking-tight">Downloads</h1>
      </div>
    </AppShellPanel>
  );
}
