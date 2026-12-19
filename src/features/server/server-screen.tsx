import { AppShellPanel } from "@/features/shell/app-shell";

export function ServerScreen() {
  return (
    <AppShellPanel label="Server">
      <div className="px-7 py-6">
        <h1 className="font-extrabold text-3xl tracking-tight">Server</h1>
      </div>
    </AppShellPanel>
  );
}
