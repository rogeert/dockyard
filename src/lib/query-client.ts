import { QueryClient } from "@tanstack/react-query";

// Everything Dockyard queries is on this machine (files, the sidecar) or a
// manifest that changes rarely, so refetching on focus would only add noise.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { refetchOnWindowFocus: false, retry: 1 },
  },
});
