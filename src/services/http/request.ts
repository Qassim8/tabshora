/**
 * The one place that talks HTTP to the Node API (docs/server/02-api.md):
 * cookies for the session, the CSRF header on every change, one automatic
 * refresh when the short access cookie has ended, and the API's error body
 * turned back into an AppError (the same codes the mock throws).
 */
import { AppError, network, type AppErrorCode } from "@/shared/errors";

const CSRF_COOKIE = "tb_csrf";
const CODES: readonly AppErrorCode[] = [
  "forbidden",
  "not_found",
  "conflict",
  "validation",
  "network",
  "unauthenticated",
  "module_disabled",
  "rate_limited",
  "password_change_required",
];

export type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | null | undefined>;
  /** Extra headers, e.g. Idempotency-Key. */
  headers?: Record<string, string>;
  /** A 401 here must not trigger a refresh (the sign-in and refresh calls). */
  noRefresh?: boolean;
};

export type Requester = <T = void>(
  path: string,
  options?: RequestOptions,
) => Promise<T>;

/** A write that carries its form's key (02-api §6): a repeat is answered, not done again. */
export const keyedWriter =
  (request: Requester) =>
  <T,>(method: "POST" | "PUT", path: string, key: string, body?: unknown) =>
    request<T>(path, {
      method,
      ...(body === undefined ? {} : { body }),
      headers: { "Idempotency-Key": key },
    });

export type RequesterDeps = {
  baseUrl: string;
  fetchFn?: typeof fetch;
  /** Reads the value of a cookie the page may see (default: document.cookie). */
  readCookie?: (name: string) => string | null;
};

const cookieFromDocument = (name: string): string | null => {
  if (typeof document === "undefined") return null;
  for (const part of document.cookie.split("; ")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
};

async function toError(res: Response): Promise<AppError> {
  try {
    const body: unknown = await res.json();
    const e = (body as { error?: { code?: unknown; message?: unknown; details?: unknown } }).error;
    if (e && typeof e.message === "string" && CODES.includes(e.code as AppErrorCode))
      return new AppError(e.code as AppErrorCode, e.message, e.details ?? undefined);
  } catch {
    // not our JSON: fall through to the generic mapping
  }
  if (res.status === 401) return new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
  if (res.status === 403) return new AppError("forbidden", "ليست لديك صلاحية لهذا الإجراء");
  if (res.status === 404) return new AppError("not_found", "غير موجود");
  if (res.status === 429) return new AppError("rate_limited", "محاولات كثيرة؛ انتظر قليلاً ثم حاول من جديد");
  return network();
}

export function createRequester(deps: RequesterDeps): Requester {
  const fetchFn = deps.fetchFn ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const readCookie = deps.readCookie ?? cookieFromDocument;
  let refreshing: Promise<boolean> | null = null;

  const send = async (path: string, o: RequestOptions): Promise<Response> => {
    const method = o.method ?? "GET";
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(o.query ?? {}))
      if (v !== null && v !== undefined) qs.set(k, String(v));
    const url = `${deps.baseUrl}${path}${qs.size ? `?${qs}` : ""}`;
    const headers: Record<string, string> = { ...o.headers };
    if (o.body !== undefined) headers["content-type"] = "application/json";
    if (method !== "GET") {
      const csrf = readCookie(CSRF_COOKIE);
      if (csrf) headers["x-csrf-token"] = csrf;
    }
    try {
      return await fetchFn(url, {
        method,
        headers,
        credentials: "same-origin",
        ...(o.body !== undefined ? { body: JSON.stringify(o.body) } : {}),
      });
    } catch {
      throw network();
    }
  };

  /** One refresh at a time: tabs and parallel requests share its answer. */
  const refresh = (): Promise<boolean> => {
    refreshing ??= send("/v1/auth/refresh", { method: "POST" })
      .then((r) => r.ok)
      .catch(() => false)
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  };

  return async <T,>(path: string, o: RequestOptions = {}): Promise<T> => {
    let res = await send(path, o);
    if (res.status === 401 && !o.noRefresh) {
      const code = await res.clone().json().then(
        (b: { error?: { code?: string } }) => b.error?.code,
        () => undefined,
      );
      if (code === undefined || code === "unauthenticated") {
        if (await refresh()) res = await send(path, o);
      }
    }
    if (!res.ok) throw await toError(res);
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  };
}
