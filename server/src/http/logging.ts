import type { Writable } from "node:stream";
import type { FastifyServerOptions } from "fastify";

/**
 * Paths pino blanks out wherever they appear (docs/server/03-auth-security.md
 * §8). Defence in depth: request bodies, urls and headers are not logged at
 * all, so these only matter if someone logs an object by mistake.
 */
export const REDACT_PATHS = [
  "req.headers.cookie",
  "req.headers.authorization",
  'req.headers["x-csrf-token"]',
  "res.headers['set-cookie']",
  "*.password",
  "*.newPassword",
  "*.currentPassword",
  "*.temporaryPassword",
  "*.phone",
  "*.email",
  "*.fullName",
  "*.documentNumber",
  "*.token",
  "body.password",
  "body.newPassword",
  "body.currentPassword",
];

export function loggerOptions(
  level: string,
  stream?: Writable,
): FastifyServerOptions["logger"] {
  if (level === "silent" && !stream) return false;
  return {
    level: level === "silent" ? "info" : level,
    redact: { paths: REDACT_PATHS, censor: "[Redacted]" },
    ...(stream ? { stream } : {}),
  };
}
