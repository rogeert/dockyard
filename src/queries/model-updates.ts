import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AppError } from "@/domain/app-error";
import type { ModelUpdates } from "@/domain/model-updates";
import {
  downloadModelUpdate,
  ignoreModelUpdate,
  modelUpdates,
} from "@/lib/tauri/model-updates";
import { queryKeys } from "./keys";

const SIX_HOURS = 6 * 60 * 60 * 1000;

/**
 * The saved update check (Rust decides when to ask Hugging Face again). For
 * "Check now", call `checkNow` from `useCheckModelUpdates`.
 */
export function useModelUpdates() {
  return useQuery<ModelUpdates, AppError>({
    queryKey: queryKeys.modelUpdates,
    queryFn: () => modelUpdates(false),
    staleTime: SIX_HOURS,
    retry: false,
  });
}

/** Forces a check and puts the result in the cache. */
export function useCheckModelUpdates() {
  const queryClient = useQueryClient();
  return useMutation<ModelUpdates, AppError, void>({
    mutationFn: () => modelUpdates(true),
    onSuccess: (result) =>
      queryClient.setQueryData(queryKeys.modelUpdates, result),
  });
}

export function useIgnoreModelUpdate() {
  const queryClient = useQueryClient();
  return useMutation<void, AppError, string>({
    mutationFn: ignoreModelUpdate,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.modelUpdates }),
  });
}

/** Resolves to the new download's id. */
export function useDownloadModelUpdate() {
  const queryClient = useQueryClient();
  return useMutation<number, AppError, string>({
    mutationFn: downloadModelUpdate,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.modelUpdates }),
  });
}
