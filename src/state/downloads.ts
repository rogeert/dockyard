import { create } from "zustand";
import type { DownloadInfo } from "@/domain/downloads";

type DownloadsState = {
  downloads: DownloadInfo[];
  error: string | null;
  setDownloads: (downloads: DownloadInfo[]) => void;
  setError: (error: string) => void;
};

/** The live download list, replaced whole by every event from Rust. */
export const useDownloads = create<DownloadsState>()((set) => ({
  downloads: [],
  error: null,
  setDownloads: (downloads) => set({ downloads }),
  setError: (error) => set({ error }),
}));
