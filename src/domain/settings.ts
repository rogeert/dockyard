import { integer, ParseError, record, string } from "./parse";

export const LOOPBACK_HOST = "127.0.0.1";
export const ALL_INTERFACES_HOST = "0.0.0.0";
export const MIN_PORT = 1024;
export const MAX_PORT = 65535;

/** Mirrors `Settings` in `src-tauri/src/settings.rs`. */
export type Settings = {
  modelsDir: string;
  server: {
    host: string;
    port: number;
  };
};

export function parseSettings(value: unknown): Settings {
  const root = record(value, "Settings");
  const server = record(root.server, "Server settings");
  const port = integer(server.port, "The port");
  if (port < 1 || port > MAX_PORT) {
    throw new ParseError("The port is out of range.");
  }
  return {
    modelsDir: string(root.modelsDir, "The models folder"),
    server: { host: string(server.host, "The host"), port },
  };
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
