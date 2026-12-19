import { Channel } from "@tauri-apps/api/core";
import { toAppError } from "@/domain/app-error";
import { isVoid } from "@/domain/models";
import { parseSample, type SystemSample } from "@/domain/system";
import { call } from "./invoke";

/** Receives a usage sample every second until `disconnectSystem`. */
export function connectSystem(
  onSample: (sample: SystemSample) => void,
  onError: (message: string) => void,
): Promise<void> {
  const channel = new Channel<unknown>();
  channel.onmessage = (raw) => {
    try {
      onSample(parseSample(raw));
    } catch (error) {
      onError(toAppError(error).message);
    }
  };
  return call("system_connect", isVoid, { onEvent: channel });
}

export function disconnectSystem(): Promise<void> {
  return call("system_disconnect", isVoid);
}
