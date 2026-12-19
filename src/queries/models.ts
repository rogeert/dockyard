import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { AppError } from "@/domain/app-error";
import type { DeleteResult, LocalModel, ScanResult } from "@/domain/models";
import {
  deleteModel,
  deletePartial,
  onModelsChanged,
  openModelsFolder,
  revealModel,
  scanModels,
} from "@/lib/tauri/models";
import { queryKeys } from "./keys";

export function useModelScan() {
  return useQuery<ScanResult, AppError>({
    queryKey: queryKeys.models,
    queryFn: scanModels,
    retry: false,
  });
}

/** Rescans whenever files in the models folder change on disk. */
export function useModelsWatcher(): void {
  const queryClient = useQueryClient();
  useEffect(
    () =>
      onModelsChanged(() => {
        // Join a scan already running rather than starting another.
        queryClient.invalidateQueries(
          { queryKey: queryKeys.models },
          { cancelRefetch: false },
        );
      }),
    [queryClient],
  );
}

export function useDeleteModel() {
  const queryClient = useQueryClient();
  return useMutation<DeleteResult, AppError, LocalModel>({
    mutationFn: (model) => deleteModel(model.id, model.files),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.models }),
  });
}

export function useDeletePartial() {
  const queryClient = useQueryClient();
  return useMutation<DeleteResult, AppError, string>({
    mutationFn: deletePartial,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.models }),
  });
}

export function useRevealModel() {
  return useMutation<void, AppError, string>({ mutationFn: revealModel });
}

export function useOpenModelsFolder() {
  return useMutation<void, AppError, void>({
    mutationFn: () => openModelsFolder(),
  });
}
