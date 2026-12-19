import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";
import type { AppError } from "@/domain/app-error";
import { toAppError } from "@/domain/app-error";
import type {
  DownloadInfo,
  ModelScores,
  Recommended,
  RepoInfo,
  SearchHit,
  SearchSort,
} from "@/domain/downloads";
import {
  cancelDownload,
  clearDownload,
  connectDownloads,
  modelScores,
  pauseDownload,
  recommendedModels,
  repoFiles,
  resumeDownload,
  resumePartial,
  searchModels,
  startDownload,
} from "@/lib/tauri/downloads";
import { hasNativeWindow } from "@/lib/tauri/window";
import { useDownloads } from "@/state/downloads";
import { queryKeys } from "./keys";

/**
 * Connects the window to the live download list, and rescans the models
 * folder whenever a download finishes so the new model shows up.
 */
export function useDownloadsConnection(): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!hasNativeWindow) return;
    const { setDownloads, setError } = useDownloads.getState();
    // Rescan when a download reaches a state that changes the folder:
    // finished (a new model) or stopped (a partial file to list).
    const settled = new Set(["done", "paused", "cancelled", "failed"]);
    let previous = new Map<number, string>();
    const apply = (downloads: DownloadInfo[]) => {
      const changed = downloads.some(
        (d) =>
          settled.has(d.state.state) && previous.get(d.id) !== d.state.state,
      );
      previous = new Map(downloads.map((d) => [d.id, d.state.state]));
      setDownloads(downloads);
      if (changed) {
        queryClient.invalidateQueries(
          { queryKey: queryKeys.models },
          { cancelRefetch: false },
        );
      }
    };
    let sawEvent = false;
    connectDownloads((downloads) => {
      sawEvent = true;
      apply(downloads);
    }, setError)
      // The reply can arrive after a newer event; keep the newer list.
      .then((downloads) => {
        if (!sawEvent) apply(downloads);
      })
      .catch((error: unknown) => setError(toAppError(error).message));
  }, [queryClient]);
}

export function useRecommended() {
  return useQuery<Recommended[], AppError>({
    queryKey: queryKeys.recommended,
    queryFn: recommendedModels,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useModelSearch(query: string, sort: SearchSort) {
  const trimmed = query.trim();
  return useQuery<SearchHit[], AppError>({
    queryKey: [...queryKeys.search(trimmed), sort],
    queryFn: () => searchModels(trimmed, sort),
    enabled: trimmed.length >= 2,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function useRepoFiles(repo: string | null) {
  return useQuery<RepoInfo, AppError>({
    queryKey: queryKeys.repo(repo ?? ""),
    queryFn: () => repoFiles(repo ?? ""),
    enabled: repo !== null,
    staleTime: 10 * 60_000,
    retry: false,
  });
}

/**
 * Repository details for a list of rows, sharing the cache with
 * `useRepoFiles`. With `fetch` false it only reads what is already cached, so
 * a long list of search hits does not call Hugging Face once per row.
 */
export function useRepoInfos(repos: readonly string[], fetch: boolean) {
  const results = useQueries({
    queries: repos.map((repo) => ({
      queryKey: queryKeys.repo(repo),
      queryFn: () => repoFiles(repo),
      enabled: fetch,
      staleTime: 10 * 60_000,
      retry: false,
    })),
  });
  const infos = new Map<string, RepoInfo>();
  results.forEach((result, index) => {
    const repo = repos[index];
    if (repo !== undefined && result.data) infos.set(repo, result.data);
  });
  return infos;
}

export function useStartDownload() {
  return useMutation<number, AppError, { repo: string; files: string[] }>({
    mutationFn: ({ repo, files }) => startDownload(repo, files),
  });
}

export function useResumePartial() {
  return useMutation<number, AppError, string>({ mutationFn: resumePartial });
}

/** Pause, resume, cancel or clear one download by id. */
export function useDownloadAction() {
  return useMutation<
    void,
    AppError,
    { id: number; action: "pause" | "resume" | "cancel" | "clear" }
  >({
    mutationFn: ({ id, action }) => {
      switch (action) {
        case "pause":
          return pauseDownload(id);
        case "resume":
          return resumeDownload(id);
        case "cancel":
          return cancelDownload(id);
        case "clear":
          return clearDownload(id);
      }
    },
  });
}

/** Repository details for a few repos with their loading and failure state, for Compare. */
export function useRepoResults(repos: readonly string[]) {
  const results = useQueries({
    queries: repos.map((repo) => ({
      queryKey: queryKeys.repo(repo),
      queryFn: () => repoFiles(repo),
      staleTime: 10 * 60_000,
      retry: false,
    })),
  });
  const infos = new Map<string, RepoInfo>();
  results.forEach((result, index) => {
    const repo = repos[index];
    if (repo !== undefined && result.data) infos.set(repo, result.data);
  });
  return {
    infos,
    pending: results.some((r) => r.isPending),
    error: results.find((r) => r.error)?.error?.message ?? null,
    retry: () => {
      for (const r of results) if (r.isError) r.refetch();
    },
  };
}

/** Reported benchmark scores per repository; a repo without any gives an empty list. */
export function useModelScores(repos: readonly string[]) {
  const results = useQueries({
    queries: repos.map((repo) => ({
      queryKey: ["scores", repo] as const,
      queryFn: () => modelScores(repo),
      staleTime: 60 * 60_000,
      retry: false,
    })),
  });
  const scores = new Map<string, ModelScores>();
  results.forEach((result, index) => {
    const repo = repos[index];
    if (repo !== undefined && result.data) scores.set(repo, result.data);
  });
  return {
    scores,
    pending: results.some((r) => r.isPending),
    failed: results.some((r) => r.isError),
  };
}
