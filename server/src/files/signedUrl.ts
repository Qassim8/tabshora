/**
 * Short-lived links to a stored file (02-api §7.6): HMAC-SHA256 over the
 * attachment id and the expiry, with FILE_URL_SECRET. The link is the whole
 * authority: whoever may see the file is checked when it is handed out.
 */
import crypto from "node:crypto";

export const FILE_URL_TTL_SECONDS = 5 * 60;

const sign = (secret: string, id: string, exp: number): Buffer =>
  crypto.createHmac("sha256", secret).update(`${id}.${exp}`).digest();

export function signedFileUrl(secret: string, id: string, now: Date): string {
  const exp = Math.floor(now.getTime() / 1000) + FILE_URL_TTL_SECONDS;
  return `/api/v1/files/${id}?exp=${exp}&sig=${sign(secret, id, exp).toString("base64url")}`;
}

/** Seconds the link still lives, or null when it is expired or not ours. */
export function checkFileUrl(secret: string, id: string, exp: number, sig: string, now: Date): number | null {
  const given = Buffer.from(sig, "base64url");
  const expected = sign(secret, id, exp);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  const left = exp - Math.floor(now.getTime() / 1000);
  return left > 0 ? left : null;
}
