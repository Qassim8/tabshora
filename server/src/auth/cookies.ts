import type { FastifyReply } from "fastify";
import { ACCESS_TTL_S, COOKIE, REFRESH_TTL_MS } from "./config";

/** Exactly the attributes of docs/server/03-auth-security.md §1. */
export const COOKIE_PATHS = {
  access: "/api",
  refresh: "/api/v1/auth",
  csrf: "/",
} as const;

export function setSessionCookies(
  reply: FastifyReply,
  tokens: { access: string; refresh: string; csrf: string },
): void {
  reply.setCookie(COOKIE.access, tokens.access, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: COOKIE_PATHS.access,
    maxAge: ACCESS_TTL_S,
  });
  reply.setCookie(COOKIE.refresh, tokens.refresh, {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: COOKIE_PATHS.refresh,
    maxAge: REFRESH_TTL_MS / 1000,
  });
  // Readable by the page: it copies the value into X-CSRF-Token.
  reply.setCookie(COOKIE.csrf, tokens.csrf, {
    httpOnly: false,
    secure: true,
    sameSite: "strict",
    path: COOKIE_PATHS.csrf,
    maxAge: REFRESH_TTL_MS / 1000,
  });
}

export function clearSessionCookies(reply: FastifyReply): void {
  reply.clearCookie(COOKIE.access, { path: COOKIE_PATHS.access });
  reply.clearCookie(COOKIE.refresh, { path: COOKIE_PATHS.refresh });
  reply.clearCookie(COOKIE.csrf, { path: COOKIE_PATHS.csrf });
}
