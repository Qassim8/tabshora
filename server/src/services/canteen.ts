/**
 * «المقصف» (docs/server/02-api.md §7.9, DEC-049): the daily revenue in paper
 * and coins, and the purchases. Its own account: nothing here reads or writes
 * the cash ledger. The rules are `shared/canteen.ts`, the messages the
 * mock's (`mocks/ops/canteen.ts`).
 */
import { sql, type Selectable, type SqlBool } from "kysely";
import {
  CANTEEN_CANCELLED,
  CANTEEN_DAY_TAKEN,
  canteenDateProblem,
  canteenReportTotals,
  canteenRights,
  canteenTotals,
  canteenWeekOf,
} from "@/shared/canteen";
import { conflict, notFound, validation } from "@/shared/errors";
import { periodProblem } from "@/shared/reports";
import {
  CancelCanteenInput,
  CreateCanteenPurchaseInput,
  CreateCanteenRevenueInput,
  UpdateCanteenPurchaseInput,
  UpdateCanteenRevenueInput,
  type CanteenPurchase,
  type CanteenReport,
  type CanteenReportStep,
  type CanteenRevenue,
  type CanteenStatus,
  type CanteenSummary,
  type CanteenWeek,
  type Id,
  type IsoDate,
} from "@/shared/schemas";
import type { Tx } from "../db";
import type { DB } from "../db/types";
import { listAccess, requirePermission, scopeCondition } from "./access";
import { writeAudit } from "./audit";
import { onBranch } from "./cash/common";
import { snapshot } from "./cash/read";
import { runIdempotent } from "./idempotency";
import { day, parse, ts, tsN, type Ctx } from "./setup/common";
import { todayFor } from "./students/common";

const REVENUE = "إيراد اليوم";
const PURCHASE = "سجل المشتريات";

/* ---------- rows ---------- */

const common = (r: Selectable<DB["canteenRevenues"] | DB["canteenPurchases"]>) => ({
  id: r.id,
  branchId: r.branchId,
  date: day(r.date),
  currency: r.currency.trim(),
  status: r.status as CanteenStatus,
  cancelReason: r.cancelReason,
  cancelledBy: r.cancelledBy,
  cancelledAt: tsN(r.cancelledAt),
  createdAt: ts(r.createdAt),
  updatedAt: ts(r.updatedAt),
  createdBy: r.createdBy,
});
const revenueOf = (r: Selectable<DB["canteenRevenues"]>): CanteenRevenue => ({
  ...common(r),
  paperMinor: Number(r.paperMinor),
  coinsMinor: Number(r.coinsMinor),
  notes: r.notes,
});
const purchaseOf = (r: Selectable<DB["canteenPurchases"]>): CanteenPurchase => ({
  ...common(r),
  amountMinor: Number(r.amountMinor),
  description: r.description,
});

/* ---------- reads ---------- */

/** The branches in use the caller may see (as the reports count them), with their currencies. */
const branchesOf = async (tx: Tx, ctx: Ctx, branchId: Id | null) => {
  const f = listAccess(ctx.actor, "view", "canteen");
  const { rows } = await sql<{ id: Id; currency: string }>`
    select b.id, coalesce(b.operating_currency, s.reference_currency) as currency
    from branches b cross join school_settings s
    where b.archived_at is null and ${scopeCondition(f, { branch: "b.id" })}
      and ${branchId ? sql<SqlBool>`b.id = ${branchId}` : sql<SqlBool>`true`}`.execute(tx);
  return rows.map((b) => ({ id: b.id, currency: b.currency.trim() }));
};

/** `GET /canteen/week`: Saturday to Thursday. */
export function canteenWeek(ctx: Ctx, q: { branchId: Id | null; date?: IsoDate }): Promise<CanteenWeek> {
  listAccess(ctx.actor, "view", "canteen");
  return snapshot(ctx, async (tx) => {
    const today = await todayFor(tx, ctx.now, q.branchId);
    const { from, to } = canteenWeekOf(q.date ?? today);
    const branches = await branchesOf(tx, ctx, q.branchId);
    const where = sql<SqlBool>`t.branch_id = any(${branches.map((b) => b.id)}::uuid[])
      and t.date between ${from}::date and ${to}::date`;
    const rowsOf = async <T>(table: "canteen_revenues" | "canteen_purchases") =>
      (
        await sql<T & { createdByName: string }>`
          select t.*, u.full_name as created_by_name from ${sql.table(table)} t join users u on u.id = t.created_by
          where ${where} order by t.date, t.created_at, t.id`.execute(tx)
      ).rows;
    const item = <T extends CanteenRevenue | CanteenPurchase>(row: T, createdByName: string) => ({
      ...row,
      createdByName,
      ...canteenRights(row, ctx.actor.grants),
    });
    const revenues = (await rowsOf<Selectable<DB["canteenRevenues"]>>("canteen_revenues")).map((r) => item(revenueOf(r), r.createdByName));
    const purchases = (await rowsOf<Selectable<DB["canteenPurchases"]>>("canteen_purchases")).map((r) => item(purchaseOf(r), r.createdByName));
    return {
      from,
      to,
      today,
      branch: branches.length === 1 ? (branches[0] ?? null) : null,
      revenues,
      purchases,
      totals: canteenTotals({ currencies: branches.map((b) => b.currency), revenues, purchases }),
    };
  });
}

/** `GET /canteen/summary`: added up in the database, one row per currency. */
export function canteenSummary(ctx: Ctx, q: { branchId: Id | null; from: IsoDate; to: IsoDate }): Promise<CanteenSummary> {
  listAccess(ctx.actor, "view", "canteen");
  const { from, to } = q;
  const why = periodProblem({ kind: "custom", from, to });
  if (why) throw validation(why);
  return snapshot(ctx, async (tx) => {
    const branches = await branchesOf(tx, ctx, q.branchId);
    const where = sql<SqlBool>`status = 'recorded' and branch_id = any(${branches.map((b) => b.id)}::uuid[])
      and date between ${from}::date and ${to}::date`;
    const revenues = await sql<{ currency: string; paper: string; coins: string }>`
      select currency, sum(paper_minor) as paper, sum(coins_minor) as coins
      from canteen_revenues where ${where} group by currency`.execute(tx);
    const purchases = await sql<{ currency: string; amount: string; n: string }>`
      select currency, sum(amount_minor) as amount, count(*) as n
      from canteen_purchases where ${where} group by currency`.execute(tx);
    return {
      from,
      to,
      totals: canteenTotals({
        currencies: branches.map((b) => b.currency),
        revenues: revenues.rows.map((r) => ({
          currency: r.currency.trim(),
          paperMinor: Number(r.paper),
          coinsMinor: Number(r.coins),
          status: "recorded",
        })),
        purchases: purchases.rows.map((p) => ({
          currency: p.currency.trim(),
          amountMinor: Number(p.amount),
          count: Number(p.n),
          status: "recorded",
        })),
      }),
    };
  });
}

/** `GET /canteen/report`: a period by day or by month; the rows are few (a branch writes one revenue a day). */
export function canteenReport(
  ctx: Ctx,
  q: { branchId: Id | null; from: IsoDate; to: IsoDate; step: CanteenReportStep },
): Promise<CanteenReport> {
  listAccess(ctx.actor, "view", "canteen");
  const { from, to, step } = q;
  const why = periodProblem({ kind: "custom", from, to });
  if (why) throw validation(why);
  return snapshot(ctx, async (tx) => {
    const branches = await branchesOf(tx, ctx, q.branchId);
    const where = sql<SqlBool>`status = 'recorded' and branch_id = any(${branches.map((b) => b.id)}::uuid[])
      and date between ${from}::date and ${to}::date`;
    const revenues = (await sql<Selectable<DB["canteenRevenues"]>>`
      select * from canteen_revenues where ${where} order by date, created_at, id`.execute(tx)).rows.map(revenueOf);
    const purchases = (await sql<Selectable<DB["canteenPurchases"]>>`
      select * from canteen_purchases where ${where} order by date, created_at, id`.execute(tx)).rows.map(purchaseOf);
    return {
      from,
      to,
      today: await todayFor(tx, ctx.now, q.branchId),
      step,
      totals: canteenReportTotals({ step, currencies: branches.map((b) => b.currency), revenues, purchases }),
      purchases:
        step === "month"
          ? []
          : purchases.map(({ id, branchId, date, currency, amountMinor, description }) => ({ id, branchId, date, currency, amountMinor, description })),
    };
  });
}

/* ---------- inside a write ---------- */

type Kind = "canteen_revenue" | "canteen_purchase";

const audit = (
  tx: Tx,
  ctx: Ctx,
  action: `${Kind}.${"create" | "update" | "cancel"}`,
  after: CanteenRevenue | CanteenPurchase,
  o: { before?: CanteenRevenue | CanteenPurchase; reason?: string } = {},
) =>
  writeAudit(tx, {
    actorId: ctx.actor.userId,
    action,
    entityType: action.slice(0, action.indexOf(".")),
    entityId: after.id,
    branchId: after.branchId,
    before: o.before,
    after,
    reason: o.reason,
    requestId: ctx.requestId,
  });

/** One write under the form's key; the answer is kept with it. */
async function write<T>(ctx: Ctx, key: string, route: string, body: unknown, status: number, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const out = await runIdempotent(ctx.db, { userId: ctx.actor.userId, key, route, body, now: ctx.now }, async (tx) => ({
    status,
    body: await fn(tx),
  }));
  return out.body as T;
}

async function checkDate(tx: Tx, ctx: Ctx, branchId: Id, date: IsoDate): Promise<void> {
  const why = canteenDateProblem(date, await todayFor(tx, ctx.now, branchId));
  if (why) throw validation(why);
}

/** The columns every new row starts with, on a branch still in use. */
async function newRow(tx: Tx, ctx: Ctx, branchId: Id) {
  const b = await sql<{ currency: string }>`
    select coalesce(b.operating_currency, s.reference_currency) as currency
    from branches b cross join school_settings s where b.id = ${branchId} and b.archived_at is null`.execute(tx);
  const row = b.rows[0];
  if (!row) throw notFound("الفرع");
  return { branchId, currency: row.currency.trim(), createdBy: ctx.actor.userId, createdAt: ctx.now, updatedAt: ctx.now };
}

/** Told in words here; two at once are settled by the unique index, with the same words. */
async function dayIsFree(tx: Tx, branchId: Id, date: IsoDate, except?: Id): Promise<void> {
  const taken = await tx.selectFrom("canteenRevenues").select("id")
    .where("branchId", "=", branchId).where("date", "=", sql<Date>`${date}::date`).where("status", "=", "recorded")
    .$if(except !== undefined, (q) => q.where("id", "!=", except ?? "")).executeTakeFirst();
  if (taken) throw conflict(CANTEEN_DAY_TAKEN);
}

/** Not found outside the caller's branches, forbidden without the right; a row's branch never changes. */
async function reach(ctx: Ctx, table: "canteenRevenues" | "canteenPurchases", id: Id, action: "update" | "cancel", what: string): Promise<void> {
  const row = await ctx.db.selectFrom(table).select("branchId").where("id", "=", id).executeTakeFirst();
  if (!row) throw notFound(what);
  onBranch(ctx, "view", "canteen", row.branchId, what);
  requirePermission(ctx.actor, action, "canteen", { branchId: row.branchId });
}

const live = <T extends { status: CanteenStatus }>(row: T): T => {
  if (row.status !== "recorded") throw conflict(CANTEEN_CANCELLED);
  return row;
};
const lockRevenue = async (tx: Tx, id: Id) =>
  live(revenueOf(await tx.selectFrom("canteenRevenues").selectAll().where("id", "=", id).forUpdate().executeTakeFirstOrThrow()));
const lockPurchase = async (tx: Tx, id: Id) =>
  live(purchaseOf(await tx.selectFrom("canteenPurchases").selectAll().where("id", "=", id).forUpdate().executeTakeFirstOrThrow()));

const cancelled = (ctx: Ctx, reason: string) => ({
  status: "cancelled",
  cancelReason: reason,
  cancelledBy: ctx.actor.userId,
  cancelledAt: ctx.now,
  updatedAt: ctx.now,
});

/* ---------- daily revenue ---------- */

/** `POST /canteen/revenues`. */
export async function createRevenue(ctx: Ctx, key: string, raw: unknown): Promise<CanteenRevenue> {
  const input = parse(CreateCanteenRevenueInput, raw);
  onBranch(ctx, "create", "canteen", input.branchId, "الفرع");
  return write(ctx, key, "POST /canteen/revenues", input, 201, async (tx) => {
    const base = await newRow(tx, ctx, input.branchId);
    await checkDate(tx, ctx, input.branchId, input.date);
    await dayIsFree(tx, input.branchId, input.date);
    const row = revenueOf(
      await tx.insertInto("canteenRevenues")
        .values({ ...base, date: input.date, paperMinor: input.paperMinor, coinsMinor: input.coinsMinor, notes: input.notes || null })
        .returningAll().executeTakeFirstOrThrow(),
    );
    await audit(tx, ctx, "canteen_revenue.create", row);
    return row;
  });
}

/** `PUT /canteen/revenues/:id`. */
export async function updateRevenue(ctx: Ctx, key: string, id: Id, raw: unknown): Promise<CanteenRevenue> {
  const input = parse(UpdateCanteenRevenueInput, raw);
  await reach(ctx, "canteenRevenues", id, "update", REVENUE);
  return write(ctx, key, "PUT /canteen/revenues/:id", { id, ...input }, 200, async (tx) => {
    const before = await lockRevenue(tx, id);
    await checkDate(tx, ctx, before.branchId, input.date);
    await dayIsFree(tx, before.branchId, input.date, id);
    const row = revenueOf(
      await tx.updateTable("canteenRevenues")
        .set({ date: input.date, paperMinor: input.paperMinor, coinsMinor: input.coinsMinor, notes: input.notes || null, updatedAt: ctx.now })
        .where("id", "=", id).returningAll().executeTakeFirstOrThrow(),
    );
    await audit(tx, ctx, "canteen_revenue.update", row, { before });
    return row;
  });
}

/** `POST /canteen/revenues/:id/cancel`: the day is free to be entered again. */
export async function cancelRevenue(ctx: Ctx, key: string, id: Id, raw: unknown): Promise<CanteenRevenue> {
  const { reason } = parse(CancelCanteenInput, raw);
  await reach(ctx, "canteenRevenues", id, "cancel", REVENUE);
  return write(ctx, key, "POST /canteen/revenues/:id/cancel", { id, reason }, 200, async (tx) => {
    const before = await lockRevenue(tx, id);
    const row = revenueOf(
      await tx.updateTable("canteenRevenues").set(cancelled(ctx, reason)).where("id", "=", id).returningAll().executeTakeFirstOrThrow(),
    );
    await audit(tx, ctx, "canteen_revenue.cancel", row, { before, reason });
    return row;
  });
}

/* ---------- purchases ---------- */

/** `POST /canteen/purchases`. */
export async function createPurchase(ctx: Ctx, key: string, raw: unknown): Promise<CanteenPurchase> {
  const input = parse(CreateCanteenPurchaseInput, raw);
  onBranch(ctx, "create", "canteen", input.branchId, "الفرع");
  return write(ctx, key, "POST /canteen/purchases", input, 201, async (tx) => {
    const base = await newRow(tx, ctx, input.branchId);
    await checkDate(tx, ctx, input.branchId, input.date);
    const row = purchaseOf(
      await tx.insertInto("canteenPurchases")
        .values({ ...base, date: input.date, amountMinor: input.amountMinor, description: input.description })
        .returningAll().executeTakeFirstOrThrow(),
    );
    await audit(tx, ctx, "canteen_purchase.create", row);
    return row;
  });
}

/** `PUT /canteen/purchases/:id`. */
export async function updatePurchase(ctx: Ctx, key: string, id: Id, raw: unknown): Promise<CanteenPurchase> {
  const input = parse(UpdateCanteenPurchaseInput, raw);
  await reach(ctx, "canteenPurchases", id, "update", PURCHASE);
  return write(ctx, key, "PUT /canteen/purchases/:id", { id, ...input }, 200, async (tx) => {
    const before = await lockPurchase(tx, id);
    await checkDate(tx, ctx, before.branchId, input.date);
    const row = purchaseOf(
      await tx.updateTable("canteenPurchases")
        .set({ date: input.date, amountMinor: input.amountMinor, description: input.description, updatedAt: ctx.now })
        .where("id", "=", id).returningAll().executeTakeFirstOrThrow(),
    );
    await audit(tx, ctx, "canteen_purchase.update", row, { before });
    return row;
  });
}

/** `POST /canteen/purchases/:id/cancel`. */
export async function cancelPurchase(ctx: Ctx, key: string, id: Id, raw: unknown): Promise<CanteenPurchase> {
  const { reason } = parse(CancelCanteenInput, raw);
  await reach(ctx, "canteenPurchases", id, "cancel", PURCHASE);
  return write(ctx, key, "POST /canteen/purchases/:id/cancel", { id, reason }, 200, async (tx) => {
    const before = await lockPurchase(tx, id);
    const row = purchaseOf(
      await tx.updateTable("canteenPurchases").set(cancelled(ctx, reason)).where("id", "=", id).returningAll().executeTakeFirstOrThrow(),
    );
    await audit(tx, ctx, "canteen_purchase.cancel", row, { before, reason });
    return row;
  });
}
