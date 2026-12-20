import { string } from "@/domain/parse";
import { call } from "./invoke";

/** The key apps send as a bearer token; null until one has been made. */
export function getApiKey(): Promise<string | null> {
  return call("get_api_key", (v) =>
    v == null ? null : string(v, "The API key"),
  );
}

/** Makes a new key. A running server keeps the old one until restarted. */
export function regenerateApiKey(): Promise<string> {
  return call("regenerate_api_key", (v) => string(v, "The API key"));
}
