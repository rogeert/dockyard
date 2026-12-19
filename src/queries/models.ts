import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { AppError } from "@/domain/app-error";
import type { DeleteResult, ScanResult } from "@/domain/models";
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
        queryClient.invalidateQueries({ queryKey: queryKeys.models });
      }),
    [queryClient],
  );
}

export function useDeleteModel() {
  const queryClient = useQueryClient();
  return useMutation<DeleteResult, AppError, string>({
    mutationFn: deleteModel,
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
