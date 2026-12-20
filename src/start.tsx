import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import {
  ErrorBoundary,
  ErrorScreen,
  ErrorScreenActions,
  ErrorScreenDetails,
  ErrorScreenHeader,
  ErrorScreenRetry,
} from "./components/error-screen";
import { resolveMode } from "./domain/appearance";
import { TrayPanel } from "./features/tray/tray-panel";
import { applyAppearance } from "./lib/apply-appearance";
import { queryClient } from "./lib/query-client";
import { windowLabel } from "./lib/tauri/window";
import { useAppearance } from "./state/appearance";
import "./index.css";

// Paint the saved theme before React renders, so a dark-mode user never sees
// a white flash on start.
{
  const { mode, accent, palette } = useAppearance.getState();
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyAppearance(resolveMode(mode, prefersDark), accent, palette);
}

// The tray panel's window is transparent so its corners can be rounded.
if (windowLabel() === "tray") document.documentElement.classList.add("tray");

const root = document.getElementById("root");
if (!root) throw new Error("The page has no #root element.");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {/* Last resort: anything not caught by a screen gets a full-window
          page with Reload, never a blank window. */}
      <ErrorBoundary
        fallback={(caught) => (
          <ErrorScreen
            caught={caught}
            where={windowLabel() === "tray" ? "the tray panel" : "the app"}
            className="h-dvh bg-background text-foreground"
          >
            <ErrorScreenHeader title="Dockyard ran into a problem" />
            <ErrorScreenActions>
              <ErrorScreenRetry
                label="Reload"
                onRetry={() => window.location.reload()}
              />
            </ErrorScreenActions>
            <ErrorScreenDetails />
          </ErrorScreen>
        )}
      >
        {/* The same bundle serves the main window and the tray panel. */}
        {windowLabel() === "tray" ? <TrayPanel /> : <App />}
      </ErrorBoundary>
    </QueryClientProvider>
  </StrictMode>,
);
