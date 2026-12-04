import type { AuditLog, Id } from "@/shared/schemas";
import type { OpContext } from "../types";

type AuditInput = {
  action: string;
  entityType: string;
  entityId: Id;
  branchId: Id | null;
  before?: object | null;
  after?: object | null;
  reason?: string | null;
};

const snapshot = (
  v: object | null | undefined,
): Record<string, unknown> | null =>
  v ? (structuredClone(v) as Record<string, unknown>) : null;

export function writeAudit(ctx: OpContext, input: AuditInput): AuditLog {
  const row: AuditLog = {
    id: ctx.newId(),
    actorId: ctx.actorId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    branchId: input.branchId,
    before: snapshot(input.before),
    after: snapshot(input.after),
    reason: input.reason ?? null,
    at: ctx.now,
  };
  ctx.db.auditLogs.push(row);
  return row;
}
