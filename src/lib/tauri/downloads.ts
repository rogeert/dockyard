import { Channel } from "@tauri-apps/api/core";
import { toAppError } from "@/domain/app-error";
import {
  type DownloadInfo,
  type ModelScores,
  parseDownloadEvent,
  parseDownloads,
  parseModelScores,
  parseRecommended,
  parseRepoInfo,
  parseSearchHits,
  type Recommended,
  type RepoInfo,
  type SearchHit,
  type SearchSort,
} from "@/domain/downloads";
import { isVoid } from "@/domain/models";
import { integer } from "@/domain/parse";
import { call } from "./invoke";

export function recommendedModels(): Promise<Recommended[]> {
  return call("recommended_models", parseRecommended);
}

export function searchModels(
  query: string,
  sort: SearchSort = "downloads",
): Promise<SearchHit[]> {
  return call("search_models", parseSearchHits, { query, sort });
}

/** Benchmark scores reported for the model a GGUF repository was made from. */
export function modelScores(repo: string): Promise<ModelScores> {
  return call("model_scores", parseModelScores, { repo });
}

export function repoFiles(repo: string): Promise<RepoInfo> {
  return call("repo_files", parseRepoInfo, { repo });
}

/** Subscribes to the download list; every event carries the whole list. */
export function connectDownloads(
  onList: (downloads: DownloadInfo[]) => void,
  onError: (message: string) => void,
): Promise<DownloadInfo[]> {
  const channel = new Channel<unknown>();
  channel.onmessage = (raw) => {
    try {
      onList(parseDownloadEvent(raw));
    } catch (error) {
      onError(toAppError(error).message);
    }
  };
  return call("downloads_connect", parseDownloads, { onEvent: channel });
}

const parseId = (value: unknown) => integer(value, "A download id");

/** Queues files of a repository. Rust looks up their sizes and checksums. */
export function startDownload(
  repo: string,
  files: readonly string[],
): Promise<number> {
  return call("start_download", parseId, { repo, files });
}

export function resumePartial(path: string): Promise<number> {
  return call("resume_partial", parseId, { path });
}

export function pauseDownload(id: number): Promise<void> {
  return call("pause_download", isVoid, { id });
}

export function resumeDownload(id: number): Promise<void> {
  return call("resume_download", isVoid, { id });
}

export function cancelDownload(id: number): Promise<void> {
  return call("cancel_download", isVoid, { id });
}

export function clearDownload(id: number): Promise<void> {
  return call("clear_download", isVoid, { id });
}
