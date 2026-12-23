/**
 * Closing a cash day and reopening it (docs/server/04-transactions.md §5, §6).
 * Both take the cashbox's row for themselves: every cash movement takes it
 * shared, so none is written between reading the expected cash and freezing
 * it. Days close in order and only the last closed one reopens; the rules are
 * `closeBlocker` and `reopenBlocker` in `shared/cashDay.ts`.
 */
import { sql } from "kysely";
import { closeBlocker, closingFigures, reopenBlocker } from "@/shared/cashDay";
import { conflict, notFound, validation } from "@/shared/errors";
import { CloseCashDayInput, ReopenCashDayInput, type CashDayClosing, type Id } from "@/shared/schemas";
import type { Json } from "../../db/types";
import { lockInOrder } from "../../db/locks";
import { writeAudit } from "../audit";
import { runIdempotent } from "../idempotency";
import { lastClosingOf } from "../payments/common";
import { parse, type Ctx } from "../setup/common";
import { todayFor } from "../students/common";
import { bookOf, boxAt, closingOf, onBranch, summaryOf } from "./common";

/** `POST /cash-closings`: the counted cash against the expected, and the whole day frozen. */
export async function closeDay(ctx: Ctx, key: string, raw: unknown): Promise<CashDayClosing> {
  const input = parse(CloseCashDayInput, raw);
  const { branchId } = await boxAt(ctx.db, input.cashboxId);
  onBranch(ctx, "close", "cashboxes", branchId, "الصندوق");
  const out = await runIdempotent(
    ctx.db,
    { userId: ctx.actor.userId, key, route: "POST /cash-closings", body: input, now: ctx.now },
    async (tx) => {
      await lockInOrder(tx, { cashboxes: [input.cashboxId], cashboxMode: "update" });
      const box = await boxAt(tx, input.cashboxId);
      const today = await todayFor(tx, ctx.now, box.branchId);
      const book = await bookOf(tx, box.id, input.date);
      const why = closeBlocker({ date: input.date, today, movements: book.movements, closings: book.closings });
      if (why) throw conflict(why);
      const summary = await summaryOf(tx, box, input.date, book);
      const notes = input.notes?.trim() || null;
      const { countedMinor, handedOverMinor } = input;
      const figures = closingFigures({ expectedMinor: summary.expectedMinor, countedMinor, handedOverMinor, notes });
      if (figures.issue) throw validation(figures.issue);

      const closing = closingOf(await tx.insertInto("cashDayClosings").values({
        cashboxId: box.id,
        branchId: box.branchId,
        date: input.date,
        currency: box.currency,
        openingMinor: summary.openingMinor,
        expectedMinor: summary.expectedMinor,
        countedMinor,
        differenceMinor: figures.differenceMinor,
        handedOverMinor,
        carriedMinor: figures.carriedMinor,
        notes,
        summary: sql<Json>`${JSON.stringify(summary)}::jsonb`,
        closedBy: ctx.actor.userId,
        closedAt: ctx.now,
      }).returningAll().executeTakeFirstOrThrow());
      await writeAudit(tx, {
        actorId: ctx.actor.userId,
        action: "cash.close",
        entityType: "cash_day_closing",
        entityId: closing.id,
        branchId: box.branchId,
        after: closing,
        reason: notes,
        requestId: ctx.requestId,
      });
      return { status: 201, body: closing };
    },
  );
  return out.body as CashDayClosing;
}

/** `POST /cash-closings/:id/reopen`: the row stays with who, when and why; closing again writes another. */
export async function reopenDay(ctx: Ctx, key: string, id: Id, raw: unknown): Promise<CashDayClosing> {
  const { reason } = parse(ReopenCashDayInput, raw);
  const found = await ctx.db.selectFrom("cashDayClosings").select(["branchId", "cashboxId"]).where("id", "=", id).executeTakeFirst();
  if (!found) throw notFound("إقفال اليوم");
  onBranch(ctx, "close", "cashboxes", found.branchId, "إقفال اليوم");
  const out = await runIdempotent(
    ctx.db,
    { userId: ctx.actor.userId, key, route: "POST /cash-closings/:id/reopen", body: { id, reason }, now: ctx.now },
    async (tx) => {
      await lockInOrder(tx, { cashboxes: [found.cashboxId], cashboxMode: "update" });
      const before = closingOf(await tx.selectFrom("cashDayClosings").selectAll().where("id", "=", id).forUpdate().executeTakeFirstOrThrow());
      const why = reopenBlocker(before, await lastClosingOf(tx, found.cashboxId));
      if (why) throw conflict(why);
      const closing = closingOf(await tx.updateTable("cashDayClosings")
        .set({ reopenedBy: ctx.actor.userId, reopenedAt: ctx.now, reopenReason: reason })
        .where("id", "=", id).returningAll().executeTakeFirstOrThrow());
      await writeAudit(tx, {
        actorId: ctx.actor.userId,
        action: "cash.reopen",
        entityType: "cash_day_closing",
        entityId: id,
        branchId: found.branchId,
        before,
        after: closing,
        reason,
        requestId: ctx.requestId,
      });
      return { status: 200, body: closing };
    },
  );
  return out.body as CashDayClosing;
}
