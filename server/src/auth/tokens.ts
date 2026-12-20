import crypto from "node:crypto";
import { z } from "zod";
import { ACCESS_TTL_S } from "./config";

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");

const Claims = z.object({
  sub: z.uuid(),
  sid: z.uuid(),
  pwd: z.boolean(),
  iat: z.number().int(),
  exp: z.number().int(),
});
export type AccessClaims = z.infer<typeof Claims>;

const HEADER = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));

const sign = (secret: string, data: string) =>
  crypto.createHmac("sha256", secret).update(data).digest();

/** HS256 access token. `pwd`: the session is restricted (temporary password). */
export function signAccess(
  secret: string,
  claims: { sub: string; sid: string; pwd: boolean },
  now: Date,
): string {
  const iat = Math.floor(now.getTime() / 1000);
  const body = b64(JSON.stringify({ ...claims, iat, exp: iat + ACCESS_TTL_S }));
  const data = `${HEADER}.${body}`;
  return `${data}.${b64(sign(secret, data))}`;
}

/** Claims of a valid, unexpired token, or null (never throws). */
export function verifyAccess(
  secret: string,
  token: string,
  now: Date,
): AccessClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, p, s] = parts as [string, string, string];
  // Only the exact HS256 header: no "none", no algorithm switching.
  if (h !== HEADER) return null;
  const expected = sign(secret, `${h}.${p}`);
  const given = Buffer.from(s, "base64url");
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected))
    return null;
  try {
    const claims = Claims.parse(JSON.parse(Buffer.from(p, "base64url").toString("utf8")));
    return claims.exp > Math.floor(now.getTime() / 1000) ? claims : null;
  } catch {
    return null;
  }
}

export const randomToken = (): string => crypto.randomBytes(32).toString("base64url");
export const hashToken = (token: string): Buffer =>
  crypto.createHash("sha256").update(token).digest();
export const emailHash = (email: string): Buffer =>
  crypto.createHash("sha256").update(email.trim().toLowerCase()).digest();
export const safeEqual = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
