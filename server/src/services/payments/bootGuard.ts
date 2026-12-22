/**
 * Before the server answers anyone (DEC-044): every receipt's public code must
 * still be derivable. A key version missing from RECEIPT_TOKEN_KEYS, or one
 * whose value was replaced (generated anew after a restore), would print
 * receipts with a code that verifies nothing, so the server refuses to start
 * and says which version is wrong. Never prints a key.
 */
import { sql } from "kysely";
import type { Db } from "../../db";
import { receiptToken, receiptTokenHash, type ReceiptKeys } from "./token";

export class ReceiptKeysError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReceiptKeysError";
  }
}

const names = (versions: number[]) => versions.map((v) => `v${v}`).join("، ");

export async function assertReceiptKeys(db: Db, keys: ReceiptKeys): Promise<void> {
  // One receipt of each version is enough to tell whether its key is the same.
  const { rows } = await sql<{ version: number; id: string; hash: Buffer; receipts: number }>`
    select distinct on (verification_key_version) verification_key_version as version, id, verification_token_hash as hash,
      (count(*) over (partition by verification_key_version))::int as receipts
    from payments where verification_key_version is not null
    order by verification_key_version, id`.execute(db);
  const missing = rows.filter((r) => !keys.has(r.version));
  if (missing.length > 0)
    throw new ReceiptKeysError(
      `RECEIPT_TOKEN_KEYS ينقصه الإصدار ${names(missing.map((r) => r.version))}، وتستعمله إيصالات محفوظة (العدد: ${missing.reduce((s, r) => s + r.receipts, 0)}). أعد المفتاح بقيمته الأصلية من نسخة الأسرار؛ لا تولّد مفتاحاً جديداً بالإصدار نفسه`,
    );
  const changed = rows.filter((r) => !receiptTokenHash(receiptToken(keys, r.id, r.version)).equals(r.hash));
  if (changed.length > 0)
    throw new ReceiptKeysError(
      `قيمة المفتاح ${names(changed.map((r) => r.version))} في RECEIPT_TOKEN_KEYS ليست التي صدرت بها الإيصالات المحفوظة. أعد القيمة الأصلية من نسخة الأسرار، وأضف المفتاح الجديد بإصدار جديد`,
    );
}
