import { QueryClient } from "@tanstack/react-query";
import { isAppError } from "@/shared/errors";

/** Retrying cannot fix these; only network errors are retried. */
const NO_RETRY = new Set([
  "forbidden",
  "not_found",
  "validation",
  "conflict",
  "unauthenticated",
]);

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: (count, error) =>
          !(isAppError(error) && NO_RETRY.has(error.code)) && count < 2,
      },
      mutations: { retry: false },
    },
  });
}
