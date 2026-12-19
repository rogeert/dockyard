/** Every query key in one place, so invalidation never misses a spelling. */
export const queryKeys = {
  settings: ["settings"] as const,
  models: ["models"] as const,
};
