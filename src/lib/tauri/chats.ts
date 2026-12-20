import {
  type Chat,
  type ChatSummary,
  parseChat,
  parseChatSummaries,
  parseChatSummary,
} from "@/domain/chats";
import { isVoid } from "@/domain/models";
import { integer } from "@/domain/parse";
import { call } from "./invoke";

/** Saved chats, newest first. */
export function listChats(): Promise<ChatSummary[]> {
  return call("list_chats", parseChatSummaries);
}

export function getChat(id: string): Promise<Chat> {
  return call("get_chat", parseChat, { id });
}

/** Creates or replaces a chat. Rust stamps `updatedAt`. */
export function saveChat(chat: Chat): Promise<ChatSummary> {
  return call("save_chat", parseChatSummary, { chat });
}

export function renameChat(id: string, title: string): Promise<ChatSummary> {
  return call("rename_chat", parseChatSummary, { id, title });
}

export function deleteChat(id: string): Promise<void> {
  return call("delete_chat", isVoid, { id });
}

/** Returns how many chats were deleted. */
export function deleteAllChats(): Promise<number> {
  return call("delete_all_chats", (n) => integer(n, "The number of chats"));
}
