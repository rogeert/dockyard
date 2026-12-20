import { describe, expect, it } from "vitest";
import {
  bulkAction,
  describeDownload,
  downloadsSummary,
  finishedIds,
  queuedIds,
  queueLabel,
  repoTitle,
} from "./download-view";
import type { DownloadInfo, DownloadState } from "./downloads";

const dl = (id: number, state: DownloadState): DownloadInfo => ({
  id,
  repo: "unsloth/Qwen3-8B-GGUF",
  file: "Qwen3-8B-Q4_K_M.gguf",
  folder: "",
  files: [],
  total: 1000,
  state,
  queuePosition: null,
});

describe("describeDownload", () => {
  it("shows percent and actions for a running download", () => {
    const v = describeDownload(
      dl(1, { state: "running", received: 500, bytesPerSecond: 0 }),
    );
    expect(v.status).toBe("50%");
    expect(v.name).toBe("Qwen3-8B");
    expect(v.quant).toBe("Q4_K_M");
    expect(v.actions).toEqual(["pause", "cancel"]);
  });
  it("offers retry and remove after a failure", () => {
    const v = describeDownload(
      dl(1, { state: "failed", message: "Disk full", received: 0 }),
    );
    expect(v.detail).toBe("Disk full");
    expect(v.actions).toEqual(["retry", "remove"]);
  });
  it("offers nothing while verifying", () => {
    expect(describeDownload(dl(1, { state: "verifying" })).actions).toEqual([]);
  });
});

describe("summaries", () => {
  const list = [
    dl(1, { state: "running", received: 1, bytesPerSecond: 1 }),
    dl(2, { state: "done" }),
    dl(3, { state: "paused", received: 1 }),
  ];
  it("counts", () => {
    expect(downloadsSummary(list)).toBe("1 in progress · 1 finished");
    expect(downloadsSummary([])).toBe("");
  });
  it("pauses what runs first, then resumes what is paused", () => {
    expect(bulkAction(list)).toEqual({ kind: "pause", ids: [1] });
    expect(bulkAction([list[2] as DownloadInfo])).toEqual({
      kind: "resume",
      ids: [3],
    });
    expect(bulkAction([list[1] as DownloadInfo])).toBeNull();
  });
  it("lists finished ids", () => {
    expect(finishedIds(list)).toEqual([2]);
  });
  it("trims the GGUF suffix", () => {
    expect(repoTitle("a/b_GGUF")).toBe("b");
  });
});

describe("queueLabel", () => {
  it("names the first places", () => {
    expect(queueLabel(null)).toBe("Waiting");
    expect(queueLabel(1)).toBe("Next");
    expect(queueLabel(2)).toBe("3rd");
    expect(queueLabel(3)).toBe("4th");
    expect(queueLabel(10)).toBe("11th");
    expect(queueLabel(11)).toBe("12th");
    expect(queueLabel(20)).toBe("21st");
  });
});

describe("queuedIds", () => {
  it("lists waiting downloads in line order", () => {
    const rows = [
      { ...dl(1, { state: "queued" }), queuePosition: 2 },
      dl(2, { state: "paused", received: 0 } as DownloadState),
      { ...dl(3, { state: "queued" }), queuePosition: 1 },
    ];
    expect(queuedIds(rows)).toEqual([3, 1]);
  });
});
