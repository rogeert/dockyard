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
};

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
    `--n-gpu-layers ${launch.gpuLayers.trim().toLowerCase() || "auto"}`,
    `--flash-attn ${launch.flashAttention}`,
  );
  if (launch.contextSize > 0) lines.push(`--ctx-size ${launch.contextSize}`);
  if (launch.threads > 0) lines.push(`--threads ${launch.threads}`);
  if (launch.parallel > 0) lines.push(`--parallel ${launch.parallel}`);
  if (launch.extraArgs.length > 0)
    lines.push(launch.extraArgs.map(quote).join(" "));
  return lines;
}

/** The command as text for the preview and for copying. */
export function formatCommand(input: CommandInput): string {
  const [program = "llama-server", ...flags] = buildCommandLines(input);
  return [program, ...flags.map((flag) => `  ${flag}`)].join("\n");
}
