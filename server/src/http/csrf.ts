import type { FastifyRequest } from "fastify";
import { AppError } from "@/shared/errors";
import { safeEqual } from "../auth/tokens";
import { COOKIE, CSRF_HEADER } from "../auth/config";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);
const REJECT = "تعذّر التحقق من الطلب؛ أعد تحميل الصفحة وحاول من جديد";

const originOf = (v: string | undefined): string | null => {
  if (!v) return null;
  try {
    return new URL(v).origin;
  } catch {
    return null;
  }
};

/**
 * Layers 2 and 3 of docs/server/03-auth-security.md §2, for every method that
 * can change something: the request must come from the app's own origin, and
 * (once a session exists) carry the double-submit token.
 * `needsToken: false` only for the sign-in request, which has no token yet.
 */
export function checkCsrf(
  req: FastifyRequest,
  appOrigin: string,
  needsToken: boolean,
): void {
  if (SAFE.has(req.method)) return;
  const site = req.headers["sec-fetch-site"];
  if (typeof site === "string" && site !== "same-origin") throw new AppError("forbidden", REJECT);
  const origin = originOf(req.headers.origin) ?? originOf(req.headers.referer);
  if (origin !== appOrigin) throw new AppError("forbidden", REJECT);
  if (!needsToken) return;
  const header = req.headers[CSRF_HEADER];
  const cookie = req.cookies[COOKIE.csrf];
  if (typeof header !== "string" || !cookie || !safeEqual(header, cookie))
    throw new AppError("forbidden", REJECT);
}
