import type {
  Recommended,
  RepoFile,
  RepoInfo,
  SearchHit,
} from "@/domain/downloads";
import recommended from "../../../src-tauri/catalog/recommended.json";
import { fakeSha } from "./models";

const GB = 1_000_000_000;
const DAY = 86_400_000;

export function demoRecommended(): Recommended[] {
  return recommended;
}

/** Bits per weight of each quantisation, close to what llama.cpp produces. */
const QUANTS: [string, number][] = [
  ["Q2_K", 3.0],
  ["Q3_K_M", 3.9],
  ["Q4_K_S", 4.6],
  ["Q4_K_M", 4.9],
  ["Q5_K_M", 5.7],
  ["Q6_K", 6.6],
  ["Q8_0", 8.5],
];

function hash(text: string): number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

function parameters(repo: string): number {
  const found = /(\d+(?:\.\d+)?)B/i.exec(repo.split("/")[1] ?? "");
  return found?.[1] ? Number(found[1]) : 7;
}

export function demoRepo(repo: string, now: number): RepoInfo {
  const name = (repo.split("/")[1] ?? repo).replace(/[-_]GGUF$/i, "");
  const params = parameters(repo);
  const files: RepoFile[] = QUANTS.map(([quant, bpw]) => {
    const path = `${name}-${quant}.gguf`;
    return {
      path,
      size: Math.round((params * GB * bpw) / 8),
      sha256: fakeSha(`${repo}/${path}`),
    };
  });
  const seed = hash(repo);
  const lower = repo.toLowerCase();
  return {
    repo,
    gated: false,
    files,
    about: {
      downloads: 40_000 + (seed % 900_000),
      likes: 120 + (seed % 2400),
      lastModified: new Date(now - (4 + (seed % 40)) * DAY).toISOString(),
      licence: lower.includes("gemma")
        ? "gemma"
        : lower.includes("llama")
          ? "llama3.2"
          : "apache-2.0",
      pipeline: lower.includes("gemma-3")
        ? "image-text-to-text"
        : "text-generation",
      parameters: Math.round(params * GB),
      architecture: lower.includes("qwen3")
        ? "qwen3"
        : lower.includes("gemma")
          ? "gemma3"
          : lower.includes("llama")
            ? "llama"
            : "llama",
      contextLength: lower.includes("qwen3") ? 40960 : 131072,
      hasProjector: lower.includes("gemma-3"),
    },
  };
}

const SEARCH: SearchHit[] = [
  hit(
    "unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF",
    1_240_000,
    410,
    "text-generation",
    14,
    "apache-2.0",
  ),
  hit("Qwen/Qwen3-14B-GGUF", 986_000, 330, "text-generation", 52, "apache-2.0"),
  hit(
    "unsloth/Qwen3-30B-A3B-GGUF",
    842_000,
    290,
    "text-generation",
    38,
    "apache-2.0",
  ),
  hit(
    "bartowski/Qwen_Qwen3-32B-GGUF",
    311_000,
    150,
    "text-generation",
    30,
    "apache-2.0",
  ),
  hit(
    "unsloth/Qwen3-8B-GGUF",
    284_000,
    120,
    "text-generation",
    60,
    "apache-2.0",
  ),
  hit(
    "lmstudio-community/Qwen3-4B-Instruct-2507-GGUF",
    203_000,
    96,
    "text-generation",
    21,
    "apache-2.0",
  ),
  hit(
    "unsloth/Qwen3-4B-Thinking-2507-GGUF",
    168_000,
    88,
    "text-generation",
    21,
    "apache-2.0",
  ),
  hit(
    "Qwen/Qwen3-Embedding-0.6B-GGUF",
    121_000,
    74,
    "feature-extraction",
    80,
    "apache-2.0",
  ),
  hit(
    "unsloth/Qwen3-VL-8B-Instruct-GGUF",
    97_000,
    61,
    "image-text-to-text",
    9,
    "apache-2.0",
  ),
  hit(
    "bartowski/Qwen_Qwen3-235B-A22B-GGUF",
    58_000,
    33,
    "text-generation",
    45,
    "apache-2.0",
  ),
];

function hit(
  repo: string,
  downloads: number,
  likes: number,
  pipeline: string,
  daysAgo: number,
  licence: string,
): SearchHit {
  return {
    repo,
    downloads,
    likes,
    pipeline,
    createdAt: new Date(Date.now() - daysAgo * DAY).toISOString(),
    licence,
  };
}

export function demoSearch(query: string): SearchHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = SEARCH.filter((h) =>
    words.every((w) => h.repo.toLowerCase().includes(w)),
  );
  return matches.length > 0 ? matches : SEARCH;
}
