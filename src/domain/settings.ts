import { integer, ParseError, record, string } from "./parse";

export const LOOPBACK_HOST = "127.0.0.1";
export const ALL_INTERFACES_HOST = "0.0.0.0";
export const MIN_PORT = 1024;
export const MAX_PORT = 65535;

export const FLASH_ATTENTION = ["auto", "on", "off"] as const;
export type FlashAttention = (typeof FLASH_ATTENTION)[number];

/** Mirrors `LaunchOptions` in `src-tauri/src/server/flags.rs`. */
export type LaunchOptions = {
  /** 0 uses the context the model was trained with. */
  contextSize: number;
  /** "auto", "all" or a layer count. */
  gpuLayers: string;
  /** 0 lets llama-server decide. */
  threads: number;
  /** 0 lets llama-server decide. */
  parallel: number;
  flashAttention: FlashAttention;
  extraArgs: string[];
};

/** Whether apps pick the model (router) or Dockyard serves one (single). */
export type ServeMode = "single" | "router";

export const MAX_LOADED_LIMIT = 16;

/** Mirrors `RouterSettings` in `src-tauri/src/settings.rs`. */
export type RouterSettings = {
  /** Most models loaded at once; the least recently used is unloaded. */
  maxLoaded: number;
  /** The most GPU memory loaded models may use, in MiB; 0 means no cap. */
  memoryCapMib: number;
};

/** Mirrors `GeneralSettings` in `src-tauri/src/settings.rs`. */
export type GeneralSettings = {
  launchAtLogin: boolean;
  startServerOnOpen: boolean;
  /** Minutes without requests before a model unloads; 0 is off. */
  idleUnloadMinutes: number;
  checkModelUpdates: boolean;
};

export const DEFAULT_GENERAL: GeneralSettings = {
  launchAtLogin: false,
  startServerOnOpen: false,
  idleUnloadMinutes: 0,
  checkModelUpdates: true,
};

/** Mirrors `ModelPreset` in `src-tauri/src/server/presets.rs`; unset means "use the global value". */
export type ModelPreset = {
  contextSize?: number;
  /** "auto", "all" or a layer count. */
  gpuLayers?: string;
  temperature?: number;
  topP?: number;
  topK?: number;
  minP?: number;
};

/** Mirrors `Settings` in `src-tauri/src/settings.rs`. */
export type Settings = {
  modelsDir: string;
  general: GeneralSettings;
  /** Keyed by model id (the path of its first file in the models folder). */
  modelPresets: Record<string, ModelPreset>;
  server: {
    /** Apps must send the API key as a bearer token. */
    requireApiKey: boolean;
    host: string;
    port: number;
    mode: ServeMode;
    router: RouterSettings;
    launch: LaunchOptions;
  };
};

export function isFlashAttention(value: unknown): value is FlashAttention {
  return FLASH_ATTENTION.some((option) => option === value);
}

function parseLaunch(value: unknown): LaunchOptions {
  const r = record(value, "Launch options");
  if (!isFlashAttention(r.flashAttention)) {
    throw new ParseError("Flash attention must be auto, on or off.");
  }
  if (!Array.isArray(r.extraArgs)) {
    throw new ParseError("The extra arguments are not a list.");
  }
  return {
    contextSize: integer(r.contextSize, "The context size"),
    gpuLayers: string(r.gpuLayers, "The GPU layers"),
    threads: integer(r.threads, "The thread count"),
    parallel: integer(r.parallel, "The parallel request count"),
    flashAttention: r.flashAttention,
    extraArgs: r.extraArgs.map((arg) => string(arg, "An extra argument")),
  };
}

function parseRouter(value: unknown): RouterSettings {
  const r = record(value, "Router settings");
  return {
    maxLoaded: integer(r.maxLoaded, "The number of models kept loaded"),
    memoryCapMib: integer(r.memoryCapMib, "The memory cap"),
  };
}

function flag(value: unknown, fallback: boolean, what: string): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") {
    throw new ParseError(`${what} is not on or off.`);
  }
  return value;
}

function parseGeneral(value: unknown): GeneralSettings {
  if (value === undefined) return DEFAULT_GENERAL;
  const r = record(value, "General settings");
  return {
    launchAtLogin: flag(
      r.launchAtLogin,
      DEFAULT_GENERAL.launchAtLogin,
      "Start at login",
    ),
    startServerOnOpen: flag(
      r.startServerOnOpen,
      DEFAULT_GENERAL.startServerOnOpen,
      "Start the server on open",
    ),
    idleUnloadMinutes:
      r.idleUnloadMinutes === undefined
        ? DEFAULT_GENERAL.idleUnloadMinutes
        : integer(r.idleUnloadMinutes, "The idle unload time"),
    checkModelUpdates: flag(
      r.checkModelUpdates,
      DEFAULT_GENERAL.checkModelUpdates,
      "Checking for model updates",
    ),
  };
}

function optionalNumber(value: unknown, what: string): number | undefined {
  if (value == null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ParseError(`${what} is not a number.`);
  }
  return value;
}

function optionalCount(value: unknown, what: string): number | undefined {
  return value == null ? undefined : integer(value, what);
}

function parsePreset(value: unknown): ModelPreset {
  const r = record(value, "A model's settings");
  const preset: ModelPreset = {};
  const contextSize = optionalCount(r.contextSize, "A context size");
  const topK = optionalCount(r.topK, "Top-k");
  const temperature = optionalNumber(r.temperature, "The temperature");
  const topP = optionalNumber(r.topP, "Top-p");
  const minP = optionalNumber(r.minP, "Min-p");
  if (contextSize !== undefined) preset.contextSize = contextSize;
  if (r.gpuLayers != null) {
    preset.gpuLayers = string(r.gpuLayers, "The GPU layers");
  }
  if (temperature !== undefined) preset.temperature = temperature;
  if (topP !== undefined) preset.topP = topP;
  if (topK !== undefined) preset.topK = topK;
  if (minP !== undefined) preset.minP = minP;
  return preset;
}

function parsePresets(value: unknown): Record<string, ModelPreset> {
  if (value === undefined) return {};
  const r = record(value, "The per-model settings");
  const out: Record<string, ModelPreset> = {};
  for (const [id, preset] of Object.entries(r)) out[id] = parsePreset(preset);
  return out;
}

export function parseSettings(value: unknown): Settings {
  const root = record(value, "Settings");
  const server = record(root.server, "Server settings");
  if (server.mode !== "single" && server.mode !== "router") {
    throw new ParseError("The serve mode must be single or router.");
  }
  const port = integer(server.port, "The port");
  if (port < 1 || port > MAX_PORT) {
    throw new ParseError("The port is out of range.");
  }
  return {
    modelsDir: string(root.modelsDir, "The models folder"),
    general: parseGeneral(root.general),
    modelPresets: parsePresets(root.modelPresets),
    server: {
      requireApiKey: flag(server.requireApiKey, false, "Requiring an API key"),
      host: string(server.host, "The host"),
      port,
      mode: server.mode,
      router: parseRouter(server.router),
      launch: parseLaunch(server.launch),
    },
  };
}

/** A whole number typed by the person, where blank means 0 ("automatic"). */
export function countProblem(input: string, max: number): string | null {
  const trimmed = input.trim();
  if (trimmed === "") return null;
  if (!/^\d+$/.test(trimmed)) return "Enter a whole number, or leave it blank.";
  if (Number(trimmed) > max) return `Use ${max.toLocaleString("en")} or less.`;
  return null;
}

export function gpuLayersProblem(input: string): string | null {
  const trimmed = input.trim().toLowerCase();
  if (trimmed === "auto" || trimmed === "all" || /^\d+$/.test(trimmed))
    return null;
  return "Enter auto, all, or a number of layers.";
}

/**
 * Splits extra arguments the way a shell would for simple cases: spaces
 * separate arguments and double quotes keep spaces inside one.
 */
export function splitArgs(input: string): string[] {
  const args: string[] = [];
  let current = "";
  let quoted = false;
  let started = false;
  for (const char of input) {
    if (char === '"') {
      quoted = !quoted;
      started = true;
    } else if (/\s/.test(char) && !quoted) {
      if (started) args.push(current);
      current = "";
      started = false;
    } else {
      current += char;
      started = true;
    }
  }
  if (started) args.push(current);
  return args;
}

/** The reverse of `splitArgs`, for showing saved arguments in a text field. */
export function joinArgs(args: readonly string[]): string {
  return args
    .map((arg) => (/\s/.test(arg) || arg === "" ? `"${arg}"` : arg))
    .join(" ");
}

/** A GPU memory cap in GB typed by the person; blank means no cap. */
export function memoryCapProblem(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed === "") return null;
  if (!/^\d+(\.\d+)?$/.test(trimmed))
    return "Enter a number of GB, or leave it blank.";
  const gb = Number(trimmed);
  if (gb < 0.5) return "Use at least 0.5 GB.";
  if (gb > 1024) return "Use 1024 GB or less.";
  return null;
}

/** Plain-language problem with a port typed by the person, or null. */
export function portProblem(input: string): string | null {
  const trimmed = input.trim();
  if (!/^\d+$/.test(trimmed)) return "Enter a number.";
  const port = Number(trimmed);
  if (port < MIN_PORT || port > MAX_PORT) {
    return `Choose a port between ${MIN_PORT} and ${MAX_PORT}.`;
  }
  return null;
}

export function isLoopback(host: string): boolean {
  return host === LOOPBACK_HOST || host === "::1";
}

/**
 * The OpenAI-compatible base URL apps on this computer point at. A server
 * listening on every interface is still reached locally through loopback.
 */
export function endpointUrl(server: { host: string; port: number }): string {
  const local =
    server.host === ALL_INTERFACES_HOST ? LOOPBACK_HOST : server.host;
  const host = local.includes(":") ? `[${local}]` : local;
  return `http://${host}:${server.port}/v1`;
}

/** The model's own settings, or an empty preset. */
export function presetFor(
  settings: Pick<Settings, "modelPresets">,
  modelId: string,
): ModelPreset {
  return Object.hasOwn(settings.modelPresets, modelId)
    ? (settings.modelPresets[modelId] ?? {})
    : {};
}

export function isPresetEmpty(preset: ModelPreset): boolean {
  return Object.values(preset).every((v) => v === undefined);
}

/**
 * Settings with the model's preset replaced. A null or empty preset removes
 * it, as Rust prunes empty ones on save.
 */
export function withPreset(
  settings: Settings,
  modelId: string,
  preset: ModelPreset | null,
): Settings {
  const rest = Object.fromEntries(
    Object.entries(settings.modelPresets).filter(([id]) => id !== modelId),
  );
  const modelPresets =
    preset === null || isPresetEmpty(preset)
      ? rest
      : { ...rest, [modelId]: preset };
  return { ...settings, modelPresets };
}

export const MAX_IDLE_MINUTES = 1440;

export const IDLE_UNLOAD_CHOICES = [
  { minutes: 0, label: "Off" },
  { minutes: 5, label: "After 5 minutes" },
  { minutes: 10, label: "After 10 minutes" },
  { minutes: 15, label: "After 15 minutes" },
  { minutes: 30, label: "After 30 minutes" },
  { minutes: 60, label: "After 1 hour" },
] as const;

/** Label for any saved value, including ones not in the list. */
export function idleUnloadLabel(minutes: number): string {
  const known = IDLE_UNLOAD_CHOICES.find((c) => c.minutes === minutes);
  if (known) return known.label;
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `After ${hours} ${hours === 1 ? "hour" : "hours"}`;
  }
  return `After ${minutes} minutes`;
}
