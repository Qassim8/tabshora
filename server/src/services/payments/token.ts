/**
 * The public check code of a receipt (02-api §8, 03-auth-security): derived
 * from the payment's id with a secret key, so it never has to be stored. The
 * database keeps its SHA-256 only, to find the receipt by it.
 *
 * 23 characters: the key's version (1–9), then the first 22 base64url
 * characters (132 bits) of HMAC-SHA256(key, payment id).
 */
import crypto from "node:crypto";

/** RECEIPT_TOKEN_KEYS, by version. New receipts use the highest. */
export type ReceiptKeys = ReadonlyMap<number, string>;

export const currentKeyVersion = (keys: ReceiptKeys): number => Math.max(...keys.keys());

export function receiptToken(keys: ReceiptKeys, paymentId: string, version = currentKeyVersion(keys)): string {
  const key = keys.get(version);
  if (key === undefined) throw new Error(`RECEIPT_TOKEN_KEYS has no v${version}`);
  const mac = crypto.createHmac("sha256", key).update(paymentId.toLowerCase()).digest("base64url");
  return `${version}${mac.slice(0, 22)}`;
}

/** The shape a code has; anything else is answered without asking the database. */
export const isReceiptToken = (s: string): boolean => /^[1-9][A-Za-z0-9_-]{22}$/.test(s);

export const receiptTokenHash = (token: string): Buffer => crypto.createHash("sha256").update(token).digest();
