/** Every query key in one place, so invalidation never misses a spelling. */
export const queryKeys = {
  settings: ["settings"] as const,
  models: ["models"] as const,
  apiKey: ["api-key"] as const,
  chats: ["chats"] as const,
  chat: (id: string) => ["chats", id] as const,
  modelUpdates: ["model-updates"] as const,
  recommended: ["recommended"] as const,
  search: (query: string) => ["search", query] as const,
  repo: (repo: string) => ["repo", repo] as const,
};
