/**
 * Retention (DEC-041), run by a timer as `tabshora_maintenance`, a role that
 * can only SELECT and DELETE `auth_events`, `sessions` and `idempotency_keys`.
 * It prints counts, never row contents.
 *
 *  - auth_events older than 12 months;
 *  - sessions that ended more than 7 days ago (a rotated token stays long
 *    enough after expiry for reuse detection and for an investigation);
 *  - idempotency keys past their 7 days.
 */
import { sql } from "kysely";
import type { Db } from "../db";

export type MaintenanceResult = {
  authEvents: number;
  sessions: number;
  idempotencyKeys: number;
};

export const AUTH_EVENTS_KEEP = "12 months";
export const SESSIONS_KEEP_AFTER_EXPIRY = "7 days";

export async function runMaintenance(db: Db, now: Date): Promise<MaintenanceResult> {
  return db.transaction().execute(async (tx) => {
    const events = await tx
      .deleteFrom("authEvents")
      .where("at", "<", sql<Date>`${now}::timestamptz - interval '12 months'`)
      .executeTakeFirst();
    const sessions = await tx
      .deleteFrom("sessions")
      .where("expiresAt", "<", sql<Date>`${now}::timestamptz - interval '7 days'`)
      .executeTakeFirst();
    const keys = await tx
      .deleteFrom("idempotencyKeys")
      .where("expiresAt", "<", sql<Date>`${now}::timestamptz`)
      .executeTakeFirst();
    return {
      authEvents: Number(events.numDeletedRows),
      sessions: Number(sessions.numDeletedRows),
      idempotencyKeys: Number(keys.numDeletedRows),
    };
  });
}
