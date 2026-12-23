/**
 * What the fees services share (B2-3b): row → contract mapping, the school's
 * finance policy, the branch currency, the family's ledger and the sibling
 * ranks. Only what registering a family needs; paid money comes from the receipts
 * (`money.ts`) through `familyLedger`.
 */
import { sql, type Selectable } from "kysely";
import { DEFAULT_FINANCE_POLICY, FinancePolicy } from "@/shared/schemas";
import type {
  Charge,
  ChargeAdjustment,
  CurrencyCode,
  DiscountPreset,
  FeeItem,
  Id,
  PaymentSchedule,
  ScheduleLine,
} from "@/shared/schemas";
import { conflict, forbidden } from "@/shared/errors";
import { FROZEN_CHARGE_MESSAGE, type SiblingRank } from "@/shared/finance";
import type { Db, Tx } from "../../db";
import type { DB } from "../../db/types";
import { day, ts, tsN, type Ctx } from "../setup/common";
import { familyMoney } from "./money";

export type Q = Db | Tx;

export const feeItemOf = (r: Selectable<DB["feeItems"]>): FeeItem => ({
  id: r.id,
  name: r.name,
  kind: r.kind as FeeItem["kind"],
  createdAt: ts(r.createdAt),
  updatedAt: ts(r.updatedAt),
  createdBy: r.createdBy,
  archivedAt: tsN(r.archivedAt),
});

export const presetOf = (r: Selectable<DB["discountPresets"]>): DiscountPreset => ({
  id: r.id,
  name: r.name,
  kind: r.kind as DiscountPreset["kind"],
  type: r.type as DiscountPreset["type"],
  value: Number(r.value),
  currency: r.currency,
  siblingOrderAtLeast: r.siblingOrderAtLeast,
  createdAt: ts(r.createdAt),
  updatedAt: ts(r.updatedAt),
  createdBy: r.createdBy,
  archivedAt: tsN(r.archivedAt),
});

export const chargeOf = (r: Selectable<DB["charges"]>): Charge => ({
  id: r.id,
  familyAccountId: r.familyAccountId,
  studentId: r.studentId,
  enrollmentId: r.enrollmentId,
  academicYearId: r.academicYearId,
  branchId: r.branchId,
  feeItemId: r.feeItemId,
  kind: r.kind as Charge["kind"],
  description: r.description,
  amountMinor: Number(r.amountMinor),
  currency: r.currency.trim(),
  chargedOn: day(r.chargedOn),
  lifecycle: r.lifecycle as Charge["lifecycle"],
  cancelReason: r.cancelReason,
  cancelledBy: r.cancelledBy,
  cancelledAt: tsN(r.cancelledAt),
  createdAt: ts(r.createdAt),
  updatedAt: ts(r.updatedAt),
  createdBy: r.createdBy,
});

export const adjustmentOf = (r: Selectable<DB["chargeAdjustments"]>): ChargeAdjustment => ({
  id: r.id,
  chargeId: r.chargeId,
  kind: r.kind as ChargeAdjustment["kind"],
  amountMinor: Number(r.amountMinor),
  inputMode: r.inputMode as ChargeAdjustment["inputMode"],
  percent: r.percent === null ? null : Number(r.percent),
  presetId: r.presetId,
  reason: r.reason,
  reversesAdjustmentId: r.reversesAdjustmentId,
  createdBy: r.createdBy,
  createdAt: ts(r.createdAt),
  approvedBy: r.approvedBy,
});

/* ---------- policy, currency, today ---------- */

/** The school's finance policy (DEC-027); fields a stored policy lacks take the defaults. */
export async function financePolicyOf(q: Q): Promise<FinancePolicy> {
  const r = await q.selectFrom("schoolSettings").select("financePolicy").executeTakeFirst();
  return FinancePolicy.parse({ ...DEFAULT_FINANCE_POLICY, ...((r?.financePolicy as object | undefined) ?? {}) });
}

/** The branch's operating currency, else the school's reference currency. */
export async function branchCurrencyOf(q: Q, branchId: Id): Promise<CurrencyCode> {
  const r = await sql<{ c: string }>`
    select coalesce(b.operating_currency, s.reference_currency) as c
    from school_settings s left join branches b on b.id = ${branchId}`.execute(q);
  return (r.rows[0]?.c ?? "").trim();
}

/** DEC-027: only roles listed in discountGrantRoles may grant a discount. */
export async function assertMayGrantDiscount(q: Q, ctx: Ctx): Promise<void> {
  const policy = await financePolicyOf(q);
  if (!ctx.actor.roleKeys.some((k) => policy.discountGrantRoles.includes(k as never)))
    throw forbidden("منح الخصومات مقصور على الأدوار المحددة في سياسات المالية");
}

export const mayGrantDiscount = async (q: Q, ctx: Ctx): Promise<boolean> =>
  assertMayGrantDiscount(q, ctx).then(
    () => true,
    () => false,
  );

/* ---------- the family ---------- */

/** The family account of a payer guardian, if it exists. */
export async function familyOfGuardian(q: Q, guardianId: Id): Promise<{ id: Id } | undefined> {
  return q.selectFrom("familyAccounts").select("id").where("guardianId", "=", guardianId).executeTakeFirst();
}

/**
 * The family's charges, their adjustments and what its receipts put on them.
 */
export async function familyLedger(q: Q, familyId: Id) {
  const charges = (await q.selectFrom("charges").selectAll().where("familyAccountId", "=", familyId).orderBy("createdAt").orderBy("id").execute()).map(chargeOf);
  const ids = charges.map((c) => c.id);
  const adjustments = ids.length
    ? (await q.selectFrom("chargeAdjustments").selectAll().where("chargeId", "in", ids).orderBy("createdAt").orderBy("id").execute()).map(adjustmentOf)
    : [];
  const { allocations } = await familyMoney(q, familyId);
  return { charges, adjustments, allocations };
}

/** The children whose payer is the guardian and who are enrolled and active in the year. */
export async function siblingRanksOf(q: Q, guardianId: Id, academicYearId: Id): Promise<SiblingRank[]> {
  const r = await sql<{ id: string; studentNumber: string; birthDate: string | Date; first: string | Date }>`
    select s.id, s.student_number as "studentNumber", s.birth_date as "birthDate",
      (select min(e.start_date) from enrollments e where e.student_id = s.id) as "first"
    from student_guardians sg join students s on s.id = sg.student_id
    where sg.guardian_id = ${guardianId} and sg.is_payer
      and exists (select 1 from enrollments e where e.student_id = s.id and e.academic_year_id = ${academicYearId} and e.status = 'active')
    order by s.student_number, s.id`.execute(q);
  return r.rows.map((x) => ({
    studentId: x.id,
    studentNumber: x.studentNumber,
    birthDate: day(x.birthDate),
    firstEnrolledOn: day(x.first),
  }));
}

/**
 * A charge on a family that is not the student's current payer (DEC-044): what
 * was paid before the change stays as it was, so nothing changes on it by hand.
 * Read under the family's lock: a payer change takes it too.
 */
export async function assertNotFrozen(q: Q, charge: Charge): Promise<void> {
  if (charge.studentId === null) return;
  const payer = await q
    .selectFrom("studentGuardians as l")
    .innerJoin("familyAccounts as f", "f.guardianId", "l.guardianId")
    .select("f.id")
    .where("l.studentId", "=", charge.studentId)
    .where("l.isPayer", "=", true)
    .executeTakeFirst();
  if (payer?.id !== charge.familyAccountId) throw conflict(FROZEN_CHARGE_MESSAGE);
}

/* ---------- schedules ---------- */

export async function scheduleOf(
  q: Q,
  familyId: Id,
  academicYearId: Id,
  currency: CurrencyCode,
): Promise<PaymentSchedule | undefined> {
  const s = await q
    .selectFrom("paymentSchedules")
    .selectAll()
    .where("familyAccountId", "=", familyId)
    .where("academicYearId", "=", academicYearId)
    .where("currency", "=", currency)
    .executeTakeFirst();
  if (!s) return undefined;
  const lines = await q
    .selectFrom("paymentScheduleLines")
    .selectAll()
    .where("scheduleId", "=", s.id)
    .orderBy("dueDate")
    .orderBy("position")
    .execute();
  return {
    id: s.id,
    familyAccountId: s.familyAccountId,
    academicYearId: s.academicYearId,
    currency: s.currency.trim(),
    lines: lines.map((l): ScheduleLine => ({ dueDate: day(l.dueDate), amountMinor: Number(l.amountMinor), label: l.label })),
    createdAt: ts(s.createdAt),
    updatedAt: ts(s.updatedAt),
    createdBy: s.createdBy,
  };
}
