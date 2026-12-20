/**
 * The audit log writer (DEC-038: every change writes one row, in the same
 * transaction). Never given sensitive or identity values (DEC-012/015):
 * a field with such a name is refused, not silently dropped, so a mistake
 * shows up in a test instead of in the log.
 */
import { sql } from "kysely";
import type { Db, Tx } from "../db";
import type { Json } from "../db/types";

const FORBIDDEN_KEY =
  /password|passwordhash|token|secret|documentnumber|nationalid|health|medical|notes?private/i;

export class AuditPayloadError extends Error {
  constructor(readonly path: string) {
    super(`audit payload holds a forbidden field: ${path}`);
    this.name = "AuditPayloadError";
  }
}

/** Throws on a forbidden field name at any depth. */
export function assertAuditSafe(value: unknown, path = ""): void {
  if (Array.isArray(value)) {
    value.forEach((v, i) => assertAuditSafe(v, `${path}[${i}]`));
    return;
  }
  if (value !== null && typeof value === "object")
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEY.test(k)) throw new AuditPayloadError(`${path}.${k}`.replace(/^\./, ""));
      assertAuditSafe(v, `${path}.${k}`);
    }
}

export type AuditEntry = {
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  branchId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  requestId?: string | null;
  at?: Date;
};

const json = (v: unknown) => (v === undefined || v === null ? null : sql<Json>`${JSON.stringify(v)}::jsonb`);

export async function writeAudit(db: Db | Tx, e: AuditEntry): Promise<void> {
  assertAuditSafe(e.before, "before");
  assertAuditSafe(e.after, "after");
  await db
    .insertInto("auditLogs")
    .values({
      actorId: e.actorId,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId,
      branchId: e.branchId ?? null,
      before: json(e.before),
      after: json(e.after),
      reason: e.reason ?? null,
      requestId: e.requestId ?? null,
      ...(e.at ? { at: e.at } : {}),
    })
    .execute();
}
