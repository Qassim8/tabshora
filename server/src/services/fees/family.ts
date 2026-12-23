/**
 * Writing a student's fees and the family's payment dates (DEC-024..027), for
 * the registration and the fees step: the same rules as the mock's
 * `mocks/ops/family.ts`, inside the caller's transaction. Each function takes
 * the transaction, so a failure anywhere undoes the whole operation.
 */
import { sql } from "kysely";
import { conflict, notFound, validation } from "@/shared/errors";
import {
  StudentFeesInput,
  type ChargeAdjustment,
  type CurrencyCode,
  type Id,
  type IsoDate,
  type ScheduleLine,
} from "@/shared/schemas";
import type { Charge } from "@/shared/schemas";
import {
  comingDates,
  belowFrozenMessage,
  feeParts,
  familyNetPaid as familyNetPaidOf,
  netOfCharge,
  percentOf,
  rescheduleRemaining,
  nothingLeftOnPayerMessage,
  suggestSchedule,
  transferredOf,
  validateAdjustment,
  yearNetPaid as yearNetPaidOf,
} from "@/shared/finance";
import { formatMoney, money } from "@/shared/money";
import type { Tx } from "../../db";
import { writeAudit } from "../audit";
import { parse, type Ctx } from "../setup/common";
import { ensureFamilyAccount, todayFor } from "../students/common";
import {
  adjustmentOf,
  assertMayGrantDiscount,
  assertNotFrozen,
  branchCurrencyOf,
  chargeOf,
  familyLedger,
  financePolicyOf,
  scheduleOf,
} from "./common";
import { assertPayerStill, lockFamilies, payerOf } from "./locks";
import { settleFamily } from "./settle";

export type DiscountSpec = {
  kind: ChargeAdjustment["kind"];
  inputMode: "amount" | "percent";
  amountMinor: number | null;
  percent: number | null;
  presetId: Id | null;
  reason: string;
};

/** The (negative) amount a discount gives on a charge; percent half-up. */
function discountAmount(charge: Charge, spec: DiscountSpec): number {
  const raw = spec.inputMode === "percent" ? percentOf(charge.amountMinor, spec.percent ?? 0) : (spec.amountMinor ?? 0);
  if (raw <= 0) throw validation("قيمة الخصم أكبر من صفر");
  return -raw;
}

/** One discount row on a charge, checked against the net and the family's paid. */
async function pushDiscount(tx: Tx, ctx: Ctx, charge: Charge, spec: DiscountSpec): Promise<ChargeAdjustment> {
  if (charge.lifecycle === "cancelled") throw conflict("لا يُخصم على رسوم ملغاة");
  await assertNotFrozen(tx, charge);
  if (spec.presetId) {
    const p = await tx.selectFrom("discountPresets").select("id").where("id", "=", spec.presetId).executeTakeFirst();
    if (!p) throw notFound("الخصم الجاهز");
  }
  const amountMinor = discountAmount(charge, spec);
  const ledger = await familyLedger(tx, charge.familyAccountId);
  const family = familyNetPaidOf(ledger, charge.currency);
  try {
    validateAdjustment({
      chargeNetMinor: netOfCharge(charge, ledger.adjustments),
      familyNetMinor: family.netMinor,
      familyPaidMinor: family.paidMinor,
      amountMinor,
      refundPolicy: (await financePolicyOf(tx)).refundPolicy,
    });
  } catch (e) {
    throw validation(e instanceof Error ? e.message : "خصم غير صالح");
  }
  const row = await tx
    .insertInto("chargeAdjustments")
    .values({
      chargeId: charge.id,
      kind: spec.kind,
      amountMinor,
      inputMode: spec.inputMode,
      percent: spec.inputMode === "percent" ? spec.percent : null,
      presetId: spec.presetId,
      reason: spec.reason,
      approvedBy: ctx.actor.userId,
      createdBy: ctx.actor.userId,
      createdAt: ctx.now,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  return adjustmentOf(row);
}

/* ---------- the family's payment dates ---------- */

/** Replaces the schedule's dates (plans, not money) and audits before and after. */
async function writeSchedule(
  tx: Tx,
  ctx: Ctx,
  familyId: Id,
  academicYearId: Id,
  currency: CurrencyCode,
  lines: ScheduleLine[],
): Promise<void> {
  const sorted = [...lines].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const before = await scheduleOf(tx, familyId, academicYearId, currency);
  let scheduleId = before?.id;
  if (scheduleId) {
    await tx.updateTable("paymentSchedules").set({ updatedAt: ctx.now }).where("id", "=", scheduleId).execute();
    await tx.deleteFrom("paymentScheduleLines").where("scheduleId", "=", scheduleId).execute();
  } else {
    const made = await tx
      .insertInto("paymentSchedules")
      .values({ familyAccountId: familyId, academicYearId, currency, createdBy: ctx.actor.userId, createdAt: ctx.now, updatedAt: ctx.now })
      .returning("id")
      .executeTakeFirstOrThrow();
    scheduleId = made.id;
  }
  if (sorted.length > 0)
    await tx
      .insertInto("paymentScheduleLines")
      .values(sorted.map((l, i) => ({ scheduleId: scheduleId as Id, position: i + 1, dueDate: l.dueDate, amountMinor: l.amountMinor, label: l.label })))
      .execute();
  await writeAudit(tx, {
    actorId: ctx.actor.userId,
    action: "family.schedule",
    entityType: "family_account",
    entityId: familyId,
    before: before ? { academicYearId, currency, lines: before.lines } : null,
    after: { academicYearId, currency, lines: sorted },
    requestId: ctx.requestId,
  });
}

export async function yearNetPaid(tx: Tx, familyId: Id, academicYearId: Id, currency: CurrencyCode, asOf?: IsoDate) {
  return yearNetPaidOf(await familyLedger(tx, familyId), academicYearId, currency, asOf);
}

/** Lines never add up to more than the year's net; empty = no schedule. */
export async function saveSchedule(tx: Tx, ctx: Ctx, familyId: Id, academicYearId: Id, currency: CurrencyCode, lines: ScheduleLine[]) {
  const { netMinor } = await yearNetPaid(tx, familyId, academicYearId, currency);
  const sum = lines.reduce((s, l) => s + l.amountMinor, 0);
  if (sum > netMinor) throw validation("مجموع مواعيد الدفع أكبر من المطلوب لهذا العام؛ خفّض مبلغ إحدى الدفعات");
  await writeSchedule(tx, ctx, familyId, academicYearId, currency, lines);
}

/** First due date of a new schedule: the year's start, or today once begun. */
export async function scheduleStartOf(tx: Tx | Ctx["db"], academicYearId: Id, today: IsoDate): Promise<IsoDate> {
  const y = await sql<{ s: string | Date }>`select start_date as s from academic_years where id = ${academicYearId}`.execute(tx);
  const start = y.rows[0] ? (typeof y.rows[0].s === "string" ? y.rows[0].s.slice(0, 10) : y.rows[0].s.toISOString().slice(0, 10)) : null;
  return start !== null && start > today ? start : today;
}

/** The policy's default schedule over the year's net (from today). */
async function applyDefaultSchedule(tx: Tx, ctx: Ctx, familyId: Id, academicYearId: Id, currency: CurrencyCode, today: IsoDate) {
  const { netMinor } = await yearNetPaid(tx, familyId, academicYearId, currency);
  const d = (await financePolicyOf(tx)).defaultSchedule;
  const lines = suggestSchedule(netMinor, d.mode, d.count, d.intervalMonths, await scheduleStartOf(tx, academicYearId, today));
  if (lines.length > 0) await writeSchedule(tx, ctx, familyId, academicYearId, currency, lines);
}

/** Spread the new remaining over the schedule's coming lines. */
async function redistributeSchedule(tx: Tx, ctx: Ctx, familyId: Id, academicYearId: Id, currency: CurrencyCode, today: IsoDate) {
  const schedule = await scheduleOf(tx, familyId, academicYearId, currency);
  if (!schedule || schedule.lines.length === 0) return applyDefaultSchedule(tx, ctx, familyId, academicYearId, currency, today);
  const { netMinor, paidMinor } = await yearNetPaid(tx, familyId, academicYearId, currency, today);
  const dates = comingDates(schedule.lines, netMinor, paidMinor, today);
  await writeSchedule(tx, ctx, familyId, academicYearId, currency, rescheduleRemaining(schedule.lines, netMinor, paidMinor, dates));
}

/* ---------- a student's fees ---------- */

const feePartsOf = async (tx: Tx, studentId: Id, feeItemId: Id, academicYearId: Id, currency: CurrencyCode, familyId: Id) => {
  const rows = await tx
    .selectFrom("charges")
    .selectAll()
    .where("studentId", "=", studentId)
    .where("feeItemId", "=", feeItemId)
    .where("academicYearId", "=", academicYearId)
    .where("currency", "=", currency)
    .where("kind", "=", "fee")
    .where("lifecycle", "=", "active")
    .execute();
  const adjustments = rows.length
    ? (await tx.selectFrom("chargeAdjustments").selectAll().where("chargeId", "in", rows.map((r) => r.id)).execute()).map(adjustmentOf)
    : [];
  return { ...feeParts(rows.map(chargeOf), familyId, adjustments), adjustments };
};

export type FeesResult = { familyAccountId: Id; chargeIds: Id[] };

/**
 * One yearly charge per student, fee item and year: new items are added,
 * changed amounts are updated (audited); discounts and the schedule follow.
 * Items left out are untouched (removing one is a cancellation). An amount is
 * the student's whole yearly fee: after a payer change, what was billed before
 * it is frozen and only the difference is on the current payer (DEC-044).
 */
export async function setStudentFees(
  tx: Tx,
  ctx: Ctx,
  raw: unknown,
  options: { audit?: boolean } = {},
): Promise<FeesResult> {
  const input = parse(StudentFeesInput, raw);
  const enr = await tx.selectFrom("enrollments").selectAll().where("id", "=", input.enrollmentId).executeTakeFirst();
  if (!enr || enr.studentId !== input.studentId) throw notFound("تسجيل الطالب");
  const year = await tx.selectFrom("academicYears").select("archivedAt").where("id", "=", enr.academicYearId).executeTakeFirst();
  if (!year || year.archivedAt !== null) throw conflict("العام الدراسي مؤرشف: لا تُضاف فيه رسوم");
  const payerId = await payerOf(tx, input.studentId);
  if (payerId === null) throw validation("حدّد ولي الأمر الدافع أولاً");
  const familyId = await ensureFamilyAccount(tx, ctx, payerId);
  // The family is the lock of every money operation (04-transactions §0.2).
  await lockFamilies(tx, [familyId]);
  await assertPayerStill(tx, input.studentId, payerId);
  const currency = await branchCurrencyOf(tx, enr.branchId);
  const today = await todayFor(tx, ctx.now, enr.branchId);
  if (new Set(input.items.map((i) => i.feeItemId)).size !== input.items.length)
    throw validation("لا يتكرر نوع الرسوم للطالب في العام نفسه");

  const touched: Id[] = [];
  const changes: { chargeId: Id; before: number | null; after: number }[] = [];
  for (const item of input.items) {
    const fee = await tx.selectFrom("feeItems").selectAll().where("id", "=", item.feeItemId).executeTakeFirst();
    if (!fee) throw notFound("نوع الرسوم");
    const { own, previous, ownMinor, frozenMinor, adjustments } = await feePartsOf(tx, input.studentId, fee.id, enr.academicYearId, currency, familyId);
    const nextMinor = item.amountMinor - frozenMinor;
    if (nextMinor < 0) throw validation(belowFrozenMessage(fee.name, formatMoney(money(frozenMinor, currency))));
    if (own) {
      touched.push(own.id);
      if (nextMinor === ownMinor) continue;
      if (nextMinor === 0) throw validation(nothingLeftOnPayerMessage(fee.name));
      // What a payer change moved away from this charge stays moved.
      const amountMinor = nextMinor - transferredOf(own.id, adjustments);
      const adj = adjustments.filter((a) => a.chargeId === own.id).reduce((s, a) => s + a.amountMinor, 0);
      if (amountMinor + adj < 0) throw validation(`مبلغ «${fee.name}» أقل من الخصومات المسجلة عليه`);
      changes.push({ chargeId: own.id, before: own.amountMinor, after: amountMinor });
      await tx.updateTable("charges").set({ amountMinor, updatedAt: ctx.now }).where("id", "=", own.id).execute();
      continue;
    }
    // All of it was billed before the payer changed: nothing on this one.
    if (nextMinor === 0) continue;
    if (fee.archivedAt && !previous) throw conflict(`نوع الرسوم «${fee.name}» مؤرشف؛ اختر نوعاً آخر`);
    const made = await tx
      .insertInto("charges")
      .values({
        familyAccountId: familyId,
        studentId: input.studentId,
        enrollmentId: enr.id,
        academicYearId: enr.academicYearId,
        branchId: enr.branchId,
        feeItemId: fee.id,
        kind: "fee",
        description: fee.name,
        amountMinor: nextMinor,
        currency,
        chargedOn: today,
        lifecycle: "active",
        // The difference comes from the former payer's charge: outside the one-fee index.
        movedFromChargeId: previous?.id ?? null,
        createdBy: ctx.actor.userId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    touched.push(made.id);
    changes.push({ chargeId: made.id, before: null, after: nextMinor });
  }

  if (input.discounts.length > 0) await assertMayGrantDiscount(tx, ctx);
  const discounts: ChargeAdjustment[] = [];
  for (const d of input.discounts) {
    const { own: charge } = await feePartsOf(tx, input.studentId, d.feeItemId, enr.academicYearId, currency, familyId);
    if (!charge) throw validation("الخصم على رسوم غير موجودة للطالب");
    discounts.push(await pushDiscount(tx, ctx, charge, d));
  }

  await settleFamily(tx, ctx, familyId, currency);
  const hasSchedule = ((await scheduleOf(tx, familyId, enr.academicYearId, currency))?.lines.length ?? 0) > 0;
  if (input.scheduleLines !== null) await saveSchedule(tx, ctx, familyId, enr.academicYearId, currency, input.scheduleLines);
  else if (input.schedule === "redistribute" && hasSchedule) await redistributeSchedule(tx, ctx, familyId, enr.academicYearId, currency, today);
  else if (input.schedule !== "keep" && !hasSchedule) await applyDefaultSchedule(tx, ctx, familyId, enr.academicYearId, currency, today);

  if (options.audit !== false && (changes.length > 0 || discounts.length > 0))
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      action: "student.fees",
      entityType: "student",
      entityId: input.studentId,
      branchId: enr.branchId,
      after: {
        familyAccountId: familyId,
        currency,
        charges: changes,
        discounts: discounts.map((d) => ({ chargeId: d.chargeId, amountMinor: d.amountMinor, kind: d.kind, percent: d.percent })),
        schedule: input.schedule,
      },
      requestId: ctx.requestId,
    });
  return { familyAccountId: familyId, chargeIds: touched };
}

export { pushDiscount };
