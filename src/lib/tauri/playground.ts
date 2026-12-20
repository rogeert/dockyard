import { Channel } from "@tauri-apps/api/core";
import { toAppError } from "@/domain/app-error";
import { isVoid } from "@/domain/models";
import { integer } from "@/domain/parse";
import {
  type PlaygroundEvent,
  parsePlaygroundEvent,
  type RequestMessage,
} from "@/domain/playground";
import { call } from "./invoke";

/**
 * Sends the conversation to the running server and streams the reply into
 * `onEvent`. Returns the request id, which `playgroundCancel` takes.
 * `model` is the name apps send, or null when the server holds one model.
 */
export function playgroundSend(
  request: {
    model: string | null;
    messages: readonly RequestMessage[];
    temperature: number | null;
  },
  onEvent: (event: PlaygroundEvent) => void,
): Promise<number> {
  const channel = new Channel<unknown>();
  channel.onmessage = (raw) => {
    try {
      onEvent(parsePlaygroundEvent(raw));
    } catch (error) {
      onEvent({ kind: "error", message: toAppError(error).message });
    }
  };
  return call("playground_send", (id) => integer(id, "A request id"), {
    ...request,
    onEvent: channel,
  });
}

export function playgroundCancel(id: number): Promise<void> {
  return call("playground_cancel", isVoid, { id });
}
