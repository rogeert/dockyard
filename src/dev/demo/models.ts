import type { ModelUpdates } from "@/domain/model-updates";
import { apiName, type LocalModel } from "@/domain/models";
import type { ModelPreset, Settings } from "@/domain/settings";

/** Everything here is invented for screenshots; nothing is read from a computer. */
const GB = 1_000_000_000;
const DAY = 86_400_000;
const HOUR = 3_600_000;

export const MODELS_DIR = "D:\\Models";

type Spec = {
  repo: string;
  file: string;
  gb: number;
  title: string;
  arch: string;
  sizeLabel: string;
  fileType: number;
  context: number;
  /** Days since the server last loaded it; null if never. */
  usedAgo: number | null;
  /** Hours for the first, days otherwise. */
  usedHours?: number;
  modifiedDaysAgo: number;
};

const SPECS: Spec[] = [
  {
    repo: "unsloth/Qwen3-14B-GGUF",
    file: "Qwen3-14B-Q4_K_M.gguf",
    gb: 9.0,
    title: "Qwen3 14B",
    arch: "qwen3",
    sizeLabel: "14B",
    fileType: 15,
    context: 40960,
    usedAgo: 0,
    usedHours: 0.1,
    modifiedDaysAgo: 9,
  },
  {
    repo: "bartowski/Llama-3.2-3B-Instruct-GGUF",
    file: "Llama-3.2-3B-Instruct-Q4_K_M.gguf",
    gb: 2.02,
    title: "Llama 3.2 3B Instruct",
    arch: "llama",
    sizeLabel: "3B",
    fileType: 15,
    context: 131072,
    usedAgo: 0,
    usedHours: 0.3,
    modifiedDaysAgo: 21,
  },
  {
    repo: "ggml-org/gpt-oss-20b-GGUF",
    file: "gpt-oss-20b-mxfp4.gguf",
    gb: 12.1,
    title: "gpt-oss 20B",
    arch: "gpt-oss",
    sizeLabel: "20B",
    fileType: 38,
    context: 131072,
    usedAgo: 0,
    usedHours: 1.2,
    modifiedDaysAgo: 14,
  },
  {
    repo: "unsloth/Qwen3-30B-A3B-GGUF",
    file: "Qwen3-30B-A3B-Q4_K_M.gguf",
    gb: 18.6,
    title: "Qwen3 30B A3B",
    arch: "qwen3moe",
    sizeLabel: "30B-A3B",
    fileType: 15,
    context: 40960,
    usedAgo: 6,
    modifiedDaysAgo: 40,
  },
  {
    repo: "unsloth/gemma-3-27b-it-GGUF",
    file: "gemma-3-27b-it-Q4_K_M.gguf",
    gb: 16.5,
    title: "Gemma 3 27B It",
    arch: "gemma3",
    sizeLabel: "27B",
    fileType: 15,
    context: 131072,
    usedAgo: 47,
    modifiedDaysAgo: 64,
  },
  {
    repo: "bartowski/Mistral-Small-3.2-24B-Instruct-2506-GGUF",
    file: "Mistral-Small-3.2-24B-Instruct-2506-Q4_K_M.gguf",
    gb: 14.3,
    title: "Mistral Small 3.2 24B Instruct 2506",
    arch: "mistral3",
    sizeLabel: "24B",
    fileType: 15,
    context: 131072,
    usedAgo: 38,
    modifiedDaysAgo: 52,
  },
  {
    repo: "unsloth/Phi-4-mini-instruct-GGUF",
    file: "Phi-4-mini-instruct-Q8_0.gguf",
    gb: 4.08,
    title: "Phi 4 Mini Instruct",
    arch: "phi3",
    sizeLabel: "3.8B",
    fileType: 7,
    context: 131072,
    usedAgo: 3,
    modifiedDaysAgo: 33,
  },
  {
    repo: "bartowski/Qwen2.5-Coder-7B-Instruct-GGUF",
    file: "Qwen2.5-Coder-7B-Instruct-Q5_K_M.gguf",
    gb: 5.44,
    title: "Qwen2.5 Coder 7B Instruct",
    arch: "qwen2",
    sizeLabel: "7B",
    fileType: 17,
    context: 32768,
    usedAgo: 71,
    modifiedDaysAgo: 95,
  },
  {
    repo: "nomic-ai/nomic-embed-text-v1.5-GGUF",
    file: "nomic-embed-text-v1.5.Q8_0.gguf",
    gb: 0.146,
    title: "Nomic Embed Text V1.5",
    arch: "nomic-bert",
    sizeLabel: "137M",
    fileType: 7,
    context: 2048,
    usedAgo: 12,
    modifiedDaysAgo: 80,
  },
];

export function demoModels(now: number): LocalModel[] {
  return SPECS.map((s) => {
    const size = Math.round(s.gb * GB);
    const path = `${s.repo}/${s.file}`;
    const usedMs =
      s.usedAgo === null
        ? null
        : s.usedAgo === 0
          ? now - (s.usedHours ?? 1) * HOUR
          : now - s.usedAgo * DAY - 3 * HOUR;
    return {
      id: path,
      stem: s.file.replace(/\.gguf$/, ""),
      folder: s.repo,
      files: [{ path, size }],
      size,
      modified: Math.floor((now - s.modifiedDaysAgo * DAY) / 1000),
      lastUsed: usedMs === null ? null : Math.round(usedMs),
      shardTotal: null,
      complete: true,
      gguf: {
        architecture: s.arch,
        name: s.title,
        sizeLabel: s.sizeLabel,
        fileType: s.fileType,
        contextLength: s.context,
      },
      headerError: null,
    };
  });
}

export const QWEN14 = "unsloth/Qwen3-14B-GGUF/Qwen3-14B-Q4_K_M.gguf";
export const LLAMA3 =
  "bartowski/Llama-3.2-3B-Instruct-GGUF/Llama-3.2-3B-Instruct-Q4_K_M.gguf";
export const GPT_OSS = "ggml-org/gpt-oss-20b-GGUF/gpt-oss-20b-mxfp4.gguf";
export const QWEN30 = "unsloth/Qwen3-30B-A3B-GGUF/Qwen3-30B-A3B-Q4_K_M.gguf";
export const PHI4 =
  "unsloth/Phi-4-mini-instruct-GGUF/Phi-4-mini-instruct-Q8_0.gguf";

/** The name apps send for each model, the way the router names them. */
export function aliasOf(models: readonly LocalModel[], id: string): string {
  const model = models.find((m) => m.id === id);
  if (!model) throw new Error(`Demo model ${id} is missing.`);
  return apiName(model, models);
}

const QWEN14_PRESET: ModelPreset = {
  contextSize: 32768,
  gpuLayers: "all",
  temperature: 0.6,
  topP: 0.95,
  topK: 20,
  minP: 0,
};

export function demoSettings(): Settings {
  return {
    modelsDir: MODELS_DIR,
    general: {
      launchAtLogin: true,
      startServerOnOpen: true,
      idleUnloadMinutes: 15,
      checkModelUpdates: true,
    },
    modelPresets: { [QWEN14]: QWEN14_PRESET },
    server: {
      requireApiKey: true,
      host: "0.0.0.0",
      port: 8080,
      mode: "router",
      router: { maxLoaded: 2, memoryCapMib: 0 },
      launch: {
        contextSize: 16384,
        gpuLayers: "auto",
        threads: 0,
        parallel: 4,
        flashAttention: "on",
        extraArgs: ["--jinja"],
      },
    },
  };
}

export const DEMO_API_KEY = "dk-demo-7f3a9c2e41b85d06a9e3c7f1";

function fakeSha(seed: string): string {
  let out = "";
  let h = 2166136261;
  for (let i = 0; out.length < 64; i += 1) {
    h = Math.imul(h ^ (seed.charCodeAt(i % seed.length) + i), 16777619);
    out += (h >>> 0).toString(16).padStart(8, "0");
  }
  return out.slice(0, 64);
}

export { fakeSha };

export function demoModelUpdates(now: number): ModelUpdates {
  const file = "Qwen3-30B-A3B-Q4_K_M.gguf";
  const size = Math.round(18.64 * GB);
  return {
    checkedAt: now - 3 * HOUR,
    updates: [
      {
        modelId: QWEN30,
        repo: "unsloth/Qwen3-30B-A3B-GGUF",
        files: [{ path: file, size, sha256: fakeSha(file) }],
        totalSize: size,
        lastModified: new Date(now - 5 * DAY).toISOString(),
      },
    ],
  };
}
