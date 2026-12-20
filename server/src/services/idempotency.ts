/**
 * `Idempotency-Key` (docs/server/02-api.md §6). The key row is written in the
 * SAME transaction as the operation: if the operation fails, the key goes
 * with it and the client can retry with the same key; if it succeeds, a
 * repeat gets the stored answer without running anything again.
 */
import crypto from "node:crypto";
import { sql } from "kysely";
import { AppError } from "@/shared/errors";
import type { Db, Tx } from "../db";
import type { Json } from "../db/types";
import { inTransaction } from "../db/transaction";

export type Stored = { status: number; body: unknown };
export type IdempotentResult = Stored & { replayed: boolean };

/** JSON with sorted keys, so the same body hashes the same however it was written. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v !== null && typeof v === "object")
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v) ?? "null";
}

export const hashRequest = (body: unknown): Buffer =>
  crypto.createHash("sha256").update(canonicalJson(body)).digest();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The header value, or validation when it is missing or not a uuid. */
export function idempotencyKeyOf(header: string | string[] | undefined): string {
  const v = Array.isArray(header) ? header[0] : header;
  if (!v || !UUID.test(v))
    throw new AppError("validation", "أعد المحاولة من النموذج؛ ينقص الطلب مفتاح منع التكرار");
  return v.toLowerCase();
}

export async function runIdempotent(
  db: Db,
  args: { userId: string; key: string; route: string; body: unknown; now: Date },
  execute: (tx: Tx) => Promise<Stored>,
): Promise<IdempotentResult> {
  const hash = hashRequest(args.body);
  return inTransaction(db, async (tx) => {
    // A concurrent request with the same key waits here for the first one to
    // commit or roll back, then either finds its answer or runs itself.
    const inserted = await tx
      .insertInto("idempotencyKeys")
      .values({
        key: args.key,
        userId: args.userId,
        route: args.route,
        requestHash: hash,
        status: "in_progress",
        createdAt: args.now,
        expiresAt: new Date(args.now.getTime() + 7 * 86_400_000),
      })
      .onConflict((oc) => oc.columns(["userId", "key"]).doNothing())
      .returning("key")
      .executeTakeFirst();

    if (!inserted) {
      const row = await tx
        .selectFrom("idempotencyKeys")
        .selectAll()
        .where("userId", "=", args.userId)
        .where("key", "=", args.key)
        .executeTakeFirstOrThrow();
      if (!row.requestHash.equals(hash) || row.route !== args.route)
        throw new AppError("conflict", "مفتاح منع التكرار مستخدم لطلب آخر");
      if (row.status === "done" && row.responseCode !== null)
        return { status: row.responseCode, body: row.responseBody, replayed: true };
      throw new AppError("conflict", "الطلب قيد التنفيذ؛ انتظر لحظة ثم حاول مرة أخرى");
    }

    const out = await execute(tx);
    await tx
      .updateTable("idempotencyKeys")
      .set({
        status: "done",
        responseCode: out.status,
        responseBody: sql<Json>`${JSON.stringify(out.body ?? null)}::jsonb`,
      })
      .where("userId", "=", args.userId)
      .where("key", "=", args.key)
      .execute();
    return { ...out, replayed: false };
  });
}
