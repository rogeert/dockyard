import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AppError } from "@/domain/app-error";
import type { Settings } from "@/domain/settings";
import {
  getSettings,
  patchSettings,
  updateSettings,
} from "@/lib/tauri/settings";
import { queryKeys } from "./keys";

export function useSettings() {
  return useQuery<Settings, AppError>({
    queryKey: queryKeys.settings,
    queryFn: getSettings,
    // Settings change only through this app; a failed read will not fix
    // itself by retrying.
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}

export function useUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation<Settings, AppError, Settings>({
    mutationFn: updateSettings,
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.settings, saved);
      // The models folder may have changed.
      queryClient.invalidateQueries({ queryKey: queryKeys.models });
    },
  });
}

/** Saves a change to part of the settings; see `patchSettings`. */
export function usePatchSettings() {
  const queryClient = useQueryClient();
  return useMutation<Settings, AppError, (current: Settings) => Settings>({
    mutationFn: patchSettings,
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.settings, saved);
      queryClient.invalidateQueries({ queryKey: queryKeys.models });
    },
  });
}

/** Saves a change to the settings, queued after any other change. */
export function useSaveSettings() {
  const update = usePatchSettings();
  return {
    save: (change: (current: Settings) => Settings): Promise<Settings> =>
      update.mutateAsync(change),
    pending: update.isPending,
    error: update.error?.message ?? null,
  };
}
