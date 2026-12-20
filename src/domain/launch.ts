import type { LaunchOptions, ServeMode } from "./settings";

export type CommandInput = {
  mode: ServeMode;
  host: string;
  port: number;
  /** Router mode: most models loaded at once. */
  maxLoaded: number;
  /** Router mode: GPU memory cap in MiB; 0 means none. */
  memoryCapMib: number;
  launch: LaunchOptions;
  /** The server is started with --api-key-file. */
  requireApiKey?: boolean;
  /** Minutes without requests before a model is unloaded; 0 or absent is off. */
  idleUnloadMinutes?: number;
};

function gpuLayers(launch: LaunchOptions): string {
  return launch.gpuLayers.trim().toLowerCase() || "auto";
}

function quote(arg: string): string {
  return /\s/.test(arg) || arg === "" ? `"${arg}"` : arg;
}

/**
 * The command Dockyard runs, one flag with its value per line. Mirrors
 * `build_args` and `build_router_args` in `src-tauri/src/server/flags.rs`;
 * paths Dockyard fills in are shown as placeholders.
 */
export function buildCommandLines(input: CommandInput): string[] {
  const { launch } = input;
  const lines: string[] = ["llama-server"];
  if (input.mode === "router") {
    lines.push(
      "--models-preset <preset file>",
      `--models-max ${input.maxLoaded}`,
      "--models-autoload",
    );
    if (input.memoryCapMib > 0) {
      lines.push(
        `--models-memory-margin <GPU memory beyond the ${input.memoryCapMib} MiB cap>`,
      );
    }
  } else {
    lines.push("--model <models folder>/<model>.gguf", "--alias <model name>");
  }
  lines.push(
    `--host ${input.host}`,
    `--port ${input.port}`,
    "--offline",
    "--log-colors off",
    `--flash-attn ${launch.flashAttention}`,
  );
  // In router mode these two live in the preset file's [*] section instead:
  // llama-server lets router arguments beat the preset, so a model's own
  // section could not override them.
  if (input.mode === "single") {
    lines.push(`--n-gpu-layers ${gpuLayers(launch)}`);
    if (launch.contextSize > 0) lines.push(`--ctx-size ${launch.contextSize}`);
  }
  if (launch.threads > 0) lines.push(`--threads ${launch.threads}`);
  if (launch.parallel > 0) lines.push(`--parallel ${launch.parallel}`);
  if (input.requireApiKey) lines.push("--api-key-file <key file>");
  if (input.idleUnloadMinutes && input.idleUnloadMinutes > 0)
    lines.push(`--sleep-idle-seconds ${input.idleUnloadMinutes * 60}`);
  if (launch.extraArgs.length > 0)
    lines.push(launch.extraArgs.map(quote).join(" "));
  return lines;
}

/** The shared `[*]` section Dockyard writes into the preset file in router mode. */
export function presetDefaultLines(input: CommandInput): string[] {
  if (input.mode !== "router") return [];
  const { launch } = input;
  return [
    `n-gpu-layers = ${gpuLayers(launch)}`,
    ...(launch.contextSize > 0 ? [`ctx-size = ${launch.contextSize}`] : []),
  ];
}

/** The command as text for the preview and for copying. */
export function formatCommand(input: CommandInput): string {
  const [program = "llama-server", ...flags] = buildCommandLines(input);
  const command = [program, ...flags.map((flag) => `  ${flag}`)].join("\n");
  const preset = presetDefaultLines(input);
  if (preset.length === 0) return command;
  return `${command}\n\n; preset file, shared section\n[*]\n${preset.join("\n")}`;
}
