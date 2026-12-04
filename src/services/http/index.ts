import type { Services } from "../contracts";

/**
 * Placeholder for the Node.js API client. Each repository will call the REST
 * endpoints and parse responses with the shared Zod schemas (bigint amounts
 * arrive as strings and are converted here). Not implemented yet.
 */
export function createHttpServices(baseUrl: string): Services {
  throw new Error(
    `مصدر البيانات http غير مُنفّذ بعد (${baseUrl}). استخدم VITE_DATA_SOURCE=mock.`,
  );
}
