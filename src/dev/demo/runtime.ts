import type { DownloadInfo } from "@/domain/downloads";
import type { LocalModel } from "@/domain/models";
import type { LogLine, RouterModel, ServerStatus } from "@/domain/server";
import type { SystemSample } from "@/domain/system";
import { aliasOf, fakeSha, LLAMA3, MODELS_DIR, QWEN14 } from "./models";

const GB = 1_000_000_000;
const MIN = 60_000;

/** A small seeded generator, so every run of the script shows the same data. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const UPTIME_MS = 134 * MIN;

export function demoStatus(now: number): ServerStatus {
  return {
    state: "running",
    model: { mode: "router", host: "0.0.0.0", port: 8080 },
    sinceMs: now - UPTIME_MS - 6_000,
    readyMs: now - UPTIME_MS,
  };
}

export function demoRouterModels(models: readonly LocalModel[]): RouterModel[] {
  return models.map((m) => {
    const loaded = m.id === QWEN14 || m.id === LLAMA3;
    return {
      id: m.id,
      alias: aliasOf(models, m.id),
      state: loaded ? "loaded" : "unloaded",
      gpuMemory:
        m.id === QWEN14
          ? 7_900_000_000
          : m.id === LLAMA3
            ? 3_100_000_000
            : null,
    };
  });
}

type Who = {
  alias: string;
  path: string;
  port: number;
  /** Generation and prompt speeds, tokens per second. */
  tps: [number, number];
  pps: [number, number];
};

const WHO = {
  qwen: {
    alias: "Qwen3-14B-Q4_K_M",
    path: `${MODELS_DIR}\\unsloth\\Qwen3-14B-GGUF\\Qwen3-14B-Q4_K_M.gguf`,
    port: 52710,
    tps: [46, 52],
    pps: [1000, 1500],
  },
  oss: {
    alias: "gpt-oss-20b-mxfp4",
    path: `${MODELS_DIR}\\ggml-org\\gpt-oss-20b-GGUF\\gpt-oss-20b-mxfp4.gguf`,
    port: 52698,
    tps: [64, 74],
    pps: [700, 1100],
  },
  llama: {
    alias: "Llama-3.2-3B-Instruct-Q4_K_M",
    path: `${MODELS_DIR}\\bartowski\\Llama-3.2-3B-Instruct-GGUF\\Llama-3.2-3B-Instruct-Q4_K_M.gguf`,
    port: 52731,
    tps: [138, 152],
    pps: [3000, 4200],
  },
} satisfies Record<string, Who>;
type Key = keyof typeof WHO;

/** Minutes after the server was ready, and which model answers. */
function schedule(rnd: () => number): { at: number; who: Key }[] {
  const out: { at: number; who: Key }[] = [];
  const add = (count: number, from: number, to: number, who: Key) => {
    for (let i = 0; i < count; i += 1) {
      out.push({ at: from + rnd() * (to - from), who });
    }
  };
  add(13, 3, 48, "qwen");
  add(7, 22, 62, "oss");
  add(9, 74, 126, "llama");
  add(10, 66, 131, "qwen");
  const sorted = out.sort((a, b) => a.at - b.at);
  // The newest answer is a quick edit from the editor.
  sorted.push({ at: 133.4, who: "qwen" });
  return sorted;
}

const pick = (rnd: () => number, [lo, hi]: [number, number]) =>
  lo + rnd() * (hi - lo);

const fixed = (n: number, width: number, digits = 2) =>
  n.toFixed(digits).padStart(width);

export function demoLogs(now: number): LogLine[] {
  const rnd = random(20261220);
  const start = now - UPTIME_MS;
  const lines: LogLine[] = [];
  let seq = 0;
  const push = (
    atMs: number,
    text: string,
    stream: LogLine["stream"] = "out",
  ) => lines.push({ seq: seq++, atMs: Math.round(atMs), stream, text });
  const stamp = (offsetMs: number) => {
    const s = Math.max(0, offsetMs) / 1000;
    const ms = Math.floor((s % 1) * 1000);
    const sec = Math.floor(s) % 60;
    const min = Math.floor(s / 60);
    return `${min}.${String(sec).padStart(2, "0")}.${String(ms).padStart(3, "0")}.${String(Math.floor(rnd() * 1000)).padStart(3, "0")}`;
  };
  const out = (atMs: number, text: string, port?: number) =>
    push(atMs, `${port ? `[${port}] ` : ""}${stamp(atMs - start)} I ${text}`);

  push(
    start - 6_000,
    "Starting llama-server in router mode on 0.0.0.0:8080, up to 2 models loaded",
    "dockyard",
  );
  out(start - 5_400, "build: 6871 (b3f1c9a) with MSVC 19.44 for x64");
  out(
    start - 5_300,
    "system info: n_threads = 8, n_threads_batch = 8, total_threads = 16",
  );
  out(
    start - 5_200,
    `srv         init: router mode, models are listed from ${MODELS_DIR}`,
  );
  out(
    start - 4_100,
    "srv          load: found 9 models, 2 can be loaded at once",
  );
  out(start - 100, "main: server is listening on http://0.0.0.0:8080");
  out(
    start - 90,
    "main: starting the main loop, models load on the first request",
  );
  push(start, "llama-server is ready on port 8080", "dockyard");

  const loaded = new Set<Key>();
  const tasks = new Map<Key, number>();
  const unloadedOss = 70;
  let ossGone = false;
  for (const request of schedule(rnd)) {
    const at = start + request.at * MIN;
    const who = WHO[request.who];
    const key = request.who;
    if (key === "llama" && !ossGone && request.at > unloadedOss) {
      out(
        at - 9_000,
        `srv       unload: unloading model '${WHO.oss.alias}' (least recently used)`,
      );
      loaded.delete("oss");
      ossGone = true;
    }
    if (!loaded.has(key)) {
      loaded.add(key);
      let t = at - 7_000;
      out(
        t,
        `srv          load: spawning server instance with name=${who.alias} on port ${who.port}`,
      );
      t += 600;
      out(t, `load_model: loading model '${who.path}'`, who.port);
      out(
        t + 900,
        "llama_model_loader: loaded meta data with 34 key-value pairs",
        who.port,
      );
      out(t + 2_400, "load_tensors: offloaded all layers to GPU", who.port);
      out(
        t + 5_600,
        `main: server is listening on http://127.0.0.1:${who.port}`,
        who.port,
      );
      out(t + 5_700, "srv  update_slots: all slots are idle", who.port);
    }
    const task = tasks.get(key) ?? 0;
    tasks.set(key, task + 2);
    const chat = rnd() < 0.55;
    const prompt =
      key === "llama"
        ? Math.round(120 + rnd() * 800)
        : Math.round((chat ? 300 : 400) + rnd() * (chat ? 1500 : 2100));
    const generated =
      key === "llama"
        ? Math.round(40 + rnd() * 260)
        : chat
          ? Math.round(150 + rnd() * 550)
          : Math.round(18 + rnd() * 70);
    const tps = pick(rnd, who.tps);
    const pps = pick(rnd, who.pps);
    const promptMs = (prompt / pps) * 1000;
    const evalMs = (generated / tps) * 1000;
    const client = rnd() < 0.7 ? "192.168.1.23" : "127.0.0.1";
    const p = who.port;
    out(
      at - promptMs - evalMs,
      `slot launch_slot_: id  0 | task ${task} | processing task`,
      p,
    );
    out(
      at,
      `slot print_timing: id  0 | task ${task} | prompt eval time = ${fixed(promptMs, 9)} ms / ${String(prompt).padStart(5)} tokens (${fixed(1000 / pps, 8)} ms per token, ${fixed(pps, 8)} tokens per second)`,
      p,
    );
    out(
      at,
      `slot print_timing: id  0 | task ${task} |        eval time = ${fixed(evalMs, 9)} ms / ${String(generated).padStart(5)} tokens (${fixed(1000 / tps, 8)} ms per token, ${fixed(tps, 8)} tokens per second)`,
      p,
    );
    out(
      at,
      `slot print_timing: id  0 | task ${task} |       total time = ${fixed(promptMs + evalMs, 9)} ms / ${String(prompt + generated).padStart(5)} tokens`,
      p,
    );
    out(
      at + 4,
      `srv  log_server_r: request: POST /v1/chat/completions ${client} 200`,
      p,
    );
    out(at + 6, "srv  update_slots: all slots are idle", p);
  }
  return lines;
}

const SAMPLES = 60;

/** The latest `SAMPLES` seconds of usage, ending now, with some work in them. */
export function demoSample(index: number, now: number): SystemSample {
  const wave = (period: number, phase: number) =>
    0.5 + 0.5 * Math.sin((index / period) * Math.PI * 2 + phase);
  const burst = Math.max(0, Math.sin(index / 9)) ** 2;
  const cpu = 11 + wave(23, 0) * 7 + burst * 9;
  const gpuLoad = Math.round(22 + burst * 58 + wave(7, 1) * 9);
  return {
    atMs: now,
    cpuName: "AMD Ryzen 7 7800X3D",
    cpu: Math.round(cpu * 10) / 10,
    memoryUsed: Math.round((17.1 + wave(40, 2) * 0.7) * GB),
    memoryTotal: 32 * GB,
    diskFree: 612 * GB,
    diskTotal: 1000 * GB,
    gpu: {
      name: "NVIDIA GeForce RTX 4070 Ti",
      load: Math.min(100, gpuLoad),
      memoryUsed: Math.round((11.1 + wave(30, 0) * 0.2) * GB),
      memoryTotal: 12_878_610_432,
      temperature: Math.round(57 + burst * 7),
    },
    serverMemory: Math.round(2.6 * GB),
  };
}

export function demoHistory(now: number): SystemSample[] {
  return Array.from({ length: SAMPLES }, (_, i) =>
    demoSample(i + 40, now - (SAMPLES - 1 - i) * 1000),
  );
}

type Spec = {
  id: number;
  repo: string;
  file: string;
  gb: number;
  state: DownloadInfo["state"];
  queuePosition: number | null;
};

const DOWNLOADS: Spec[] = [
  {
    id: 1,
    repo: "unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF",
    file: "Qwen3-Coder-30B-A3B-Instruct-Q4_K_M.gguf",
    gb: 18.56,
    state: {
      state: "running",
      received: 7_420_000_000,
      bytesPerSecond: 46_800_000,
    },
    queuePosition: null,
  },
  {
    id: 2,
    repo: "bartowski/DeepSeek-R1-Distill-Qwen-14B-GGUF",
    file: "DeepSeek-R1-Distill-Qwen-14B-Q4_K_M.gguf",
    gb: 8.99,
    state: { state: "queued" },
    queuePosition: 1,
  },
  {
    id: 3,
    repo: "unsloth/gemma-3-12b-it-GGUF",
    file: "gemma-3-12b-it-Q5_K_M.gguf",
    gb: 8.44,
    state: { state: "queued" },
    queuePosition: 2,
  },
  {
    id: 4,
    repo: "bartowski/Mistral-Nemo-Instruct-2407-GGUF",
    file: "Mistral-Nemo-Instruct-2407-Q6_K.gguf",
    gb: 10.06,
    state: { state: "paused", received: 4_210_000_000 },
    queuePosition: null,
  },
  {
    id: 5,
    repo: "unsloth/Qwen3-4B-GGUF",
    file: "Qwen3-4B-Q4_K_M.gguf",
    gb: 2.5,
    state: { state: "done" },
    queuePosition: null,
  },
];

export function demoDownloads(): DownloadInfo[] {
  return DOWNLOADS.map((d) => {
    const total = Math.round(d.gb * GB);
    return {
      id: d.id,
      repo: d.repo,
      file: d.file,
      folder: d.repo,
      files: [
        { path: d.file, size: total, sha256: fakeSha(`${d.repo}/${d.file}`) },
      ],
      total,
      state: d.state,
      queuePosition: d.queuePosition,
    };
  });
}
