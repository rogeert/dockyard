import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { resolveMode } from "./domain/appearance";
import { applyAppearance } from "./lib/apply-appearance";
import { queryClient } from "./lib/query-client";
import { useAppearance } from "./state/appearance";
import "./index.css";

// Paint the saved theme before React renders, so a dark-mode user never sees
// a white flash on start.
{
  const { mode, accent } = useAppearance.getState();
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyAppearance(resolveMode(mode, prefersDark), accent);
}

const root = document.getElementById("root");
if (!root) throw new Error("The page has no #root element.");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
