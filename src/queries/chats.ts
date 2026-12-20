import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { AppError } from "@/domain/app-error";
import { type ChatSummary, toLoadedChat } from "@/domain/chats";
import { modelTitle, type ScanResult } from "@/domain/models";
import {
  deleteAllChats,
  deleteChat,
  getChat,
  listChats,
  renameChat,
} from "@/lib/tauri/chats";
import { usePlayground } from "@/state/playground";
import { queryKeys } from "./keys";

/** Saved chats, newest first. Readable whether or not the server runs. */
export function useChats() {
  return useQuery<ChatSummary[], AppError>({
    queryKey: queryKeys.chats,
    queryFn: listChats,
    retry: false,
  });
}

/** Refreshes the list whenever the Playground finishes saving a chat. */
export function useChatListSync(): void {
  const queryClient = useQueryClient();
  useEffect(
    () =>
      usePlayground.subscribe((state, previous) => {
        if (state.saveTick !== previous.saveTick) {
          queryClient.invalidateQueries({ queryKey: queryKeys.chats });
        }
      }),
    [queryClient],
  );
}

/** Loads a chat and puts it on screen, saving the one it replaces. */
export function useOpenChat() {
  const queryClient = useQueryClient();
  return useMutation<void, AppError, string>({
    mutationFn: async (id) => {
      const chat = toLoadedChat(
        await queryClient.fetchQuery({
          queryKey: queryKeys.chat(id),
          queryFn: () => getChat(id),
          staleTime: 0,
        }),
      );
      const store = usePlayground.getState();
      store.openChat(chat);
      // Pick the model that answered, if it is still installed.
      const scan = queryClient.getQueryData<ScanResult>(queryKeys.models);
      const same = scan?.models.find(
        (model) => model.complete && modelTitle(model) === chat.model,
      );
      if (same) store.selectModel(same.id);
    },
  });
}

export function useRenameChat() {
  const queryClient = useQueryClient();
  return useMutation<ChatSummary, AppError, { id: string; title: string }>({
    mutationFn: async ({ id, title }) => {
      await usePlayground.getState().whenSaved();
      return renameChat(id, title);
    },
    onSuccess: (summary) =>
      usePlayground.getState().setTitle(summary.id, summary.title),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.chats }),
  });
}

export function useDeleteChat() {
  const queryClient = useQueryClient();
  return useMutation<void, AppError, string>({
    mutationFn: async (id) => {
      // A save still on its way would bring the chat back.
      usePlayground.getState().forget([id]);
      await usePlayground.getState().whenSaved();
      await deleteChat(id);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.chats }),
  });
}

export function useDeleteAllChats() {
  const queryClient = useQueryClient();
  return useMutation<number, AppError, void>({
    mutationFn: async () => {
      usePlayground.getState().forget("all");
      await usePlayground.getState().whenSaved();
      return deleteAllChats();
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.chats }),
  });
}
