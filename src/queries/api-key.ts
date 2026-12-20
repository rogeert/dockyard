import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AppError } from "@/domain/app-error";
import { getApiKey, regenerateApiKey } from "@/lib/tauri/api-key";
import { queryKeys } from "./keys";

export function useApiKey() {
  return useQuery<string | null, AppError>({
    queryKey: queryKeys.apiKey,
    queryFn: getApiKey,
    retry: false,
  });
}

export function useRegenerateApiKey() {
  const queryClient = useQueryClient();
  return useMutation<string, AppError, void>({
    mutationFn: () => regenerateApiKey(),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.apiKey }),
  });
}
