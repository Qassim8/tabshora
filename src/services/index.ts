/**
 * The single place that decides where data comes from.
 * Switching to the real API = implementing services/http, nothing else.
 */
import type { Id } from "@/shared/schemas";
import type { Services } from "./contracts";
import { createMockServices } from "./mock";
import { createHttpServices } from "./http";
import { getDb } from "@/mocks/db";

export type * from "./contracts";

let actorProvider: () => Id | null = () => null;

/** Mock mode only: who is "logged in" (the dev user switcher sets this). */
export function setActorProvider(fn: () => Id | null): void {
  actorProvider = fn;
}

export const dataSource = import.meta.env.VITE_DATA_SOURCE ?? "mock";

const parseRate = (v: string | undefined) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
};

export const services: Services =
  dataSource === "http"
    ? createHttpServices(import.meta.env.VITE_API_URL ?? "/api")
    : createMockServices({
        getDb,
        getActorId: () => actorProvider(),
        failRate: parseRate(import.meta.env.VITE_MOCK_FAIL_RATE),
        ...(import.meta.env.MODE === "test"
          ? { minDelay: 0, maxDelay: 0 }
          : {}),
      });
