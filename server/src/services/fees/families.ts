/**
 * The families the finance screens read, loaded in bulk: each one with its
 * payer, the children who have them as payer, charges, adjustments, payment
 * dates and paid money. The figures are then computed by the shared functions,
 * exactly as the mock does. Also the sibling-discount alerts of a family.
 */
import {
  familyAccountSummary,
  familyStanding,
  liveAdjustments,
  siblingDiscountAlerts,
  unallocatedCredit,
  type SiblingRank,
} from "@/shared/finance";
import type {
  AccountStanding,
  AccountSummary,
  Charge,
  ChargeAdjustment,
  Guardian,
  Id,
  IsoDate,
  PaymentSchedule,
} from "@/shared/schemas";
import { can, type AccessFilter } from "@/shared/permissions";
import { day, ts } from "../setup/common";
import { guardianOf } from "../students/common";
import { adjustmentOf, chargeOf, presetOf, financePolicyOf, siblingRanksOf, type Q } from "./common";
import { moneyOfFamilies, type FamilyMoney } from "./money";

export type FamilyAccountRow = {
  payerNumber: string;
  id: Id;
  guardianId: Id;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: Id;
};

export type FamilyEnrollment = {
  studentId: Id;
  academicYearId: Id;
  branchId: Id;
  sectionId: Id;
  status: string;
  startDate: string;
};

export type LoadedFamily = {
  account: FamilyAccountRow;
  guardian: Guardian;
  /** Students whose payer is the family's guardian (any status). */
  kidIds: Set<Id>;
  enrollments: FamilyEnrollment[];
  charges: Charge[];
  adjustments: ChargeAdjustment[];
  schedules: PaymentSchedule[];
  money: FamilyMoney;
  /** Branches of the children's enrollments and of the charges. */
  branches: Set<Id>;
};

const groupBy = <T>(rows: T[], key: (r: T) => Id) => {
  const out = new Map<Id, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = out.get(k);
    if (list) list.push(r);
    else out.set(k, [r]);
  }
  return out;
};

export async function loadFamilies(q: Q, ids: readonly Id[]): Promise<LoadedFamily[]> {
  if (ids.length === 0) return [];
  const accounts = await q.selectFrom("familyAccounts").selectAll().where("id", "in", [...ids]).orderBy("createdAt").orderBy("id").execute();
  const guardianIds = accounts.map((a) => a.guardianId);
  if (guardianIds.length === 0) return [];
  const guardians = new Map(
    (await q.selectFrom("guardians").selectAll().where("id", "in", guardianIds).execute()).map((g) => [g.id, guardianOf(g)]),
  );
  const links = await q.selectFrom("studentGuardians").select(["studentId", "guardianId"]).where("isPayer", "=", true).where("guardianId", "in", guardianIds).execute();
  const kids = groupBy(links, (l) => l.guardianId);
  const enrollments = links.length
    ? (await q.selectFrom("enrollments")
        .select(["studentId", "academicYearId", "branchId", "sectionId", "status", "startDate"])
        .where("studentId", "in", links.map((l) => l.studentId))
        .execute()
      ).map((e) => ({ ...e, startDate: day(e.startDate) }))
    : [];
  const enrollmentsOf = groupBy(enrollments, (e) => e.studentId);
  const charges = (await q.selectFrom("charges").selectAll().where("familyAccountId", "in", [...ids]).orderBy("createdAt").orderBy("id").execute()).map(chargeOf);
  const chargesOf = groupBy(charges, (c) => c.familyAccountId);
  const adjustments = charges.length
    ? (await q.selectFrom("chargeAdjustments").selectAll().where("chargeId", "in", charges.map((c) => c.id)).orderBy("createdAt").orderBy("id").execute()).map(adjustmentOf)
    : [];
  const adjustmentsOf = groupBy(adjustments, (a) => a.chargeId);
  const schedules = await q.selectFrom("paymentSchedules").selectAll().where("familyAccountId", "in", [...ids]).execute();
  const lines = schedules.length
    ? await q.selectFrom("paymentScheduleLines").selectAll().where("scheduleId", "in", schedules.map((s) => s.id)).orderBy("dueDate").orderBy("position").execute()
    : [];
  const linesOf = groupBy(lines, (l) => l.scheduleId);
  const schedulesOf = groupBy(schedules, (s) => s.familyAccountId);

  const money = await moneyOfFamilies(q, ids);
  const out: LoadedFamily[] = [];
  for (const a of accounts) {
    const guardian = guardians.get(a.guardianId);
    if (!guardian) continue;
    const kidIds = new Set((kids.get(a.guardianId) ?? []).map((l) => l.studentId));
    const own = chargesOf.get(a.id) ?? [];
    const enr = [...kidIds].flatMap((id) => enrollmentsOf.get(id) ?? []);
    out.push({
      account: { id: a.id, guardianId: a.guardianId, payerNumber: a.payerNumber, notes: a.notes, createdAt: ts(a.createdAt), updatedAt: ts(a.updatedAt), createdBy: a.createdBy },
      guardian,
      kidIds,
      enrollments: enr,
      charges: own,
      adjustments: own.flatMap((c) => adjustmentsOf.get(c.id) ?? []),
      schedules: (schedulesOf.get(a.id) ?? []).map((s) => ({
        id: s.id,
        familyAccountId: s.familyAccountId,
        academicYearId: s.academicYearId,
        currency: s.currency.trim(),
        lines: (linesOf.get(s.id) ?? []).map((l) => ({ dueDate: day(l.dueDate), amountMinor: Number(l.amountMinor), label: l.label })),
        createdAt: ts(s.createdAt),
        updatedAt: ts(s.updatedAt),
        createdBy: s.createdBy,
      })),
      money: money.get(a.id) ?? { payments: [], allocations: [] },
      branches: new Set([...enr.map((e) => e.branchId), ...own.map((c) => c.branchId)]),
    });
  }
  return out;
}

export const sees = (f: AccessFilter, family: Pick<LoadedFamily, "branches">) =>
  f.all || [...family.branches].some((b) => f.branchIds.has(b));

/** The family passes when the caller may do `action` on fees in any of its branches. */
export const mayOnFamily = (grants: Parameters<typeof can>[0], action: "view" | "create" | "update" | "cancel", family: Pick<LoadedFamily, "branches">) =>
  [...family.branches].some((branchId) => can(grants, action, "fees", { branchId }));

export const ledgerOfLoaded = (f: LoadedFamily) => ({
  charges: f.charges,
  adjustments: f.adjustments,
  allocations: f.money.allocations,
});

export const summariesOf = (f: LoadedFamily, asOf: IsoDate, academicYearId?: Id): AccountSummary[] =>
  familyAccountSummary(
    {
      ...ledgerOfLoaded(f),
      schedules: f.schedules,
      credit: unallocatedCredit(f.money.payments, f.money.allocations),
    },
    asOf,
    academicYearId,
  );

/** The payment status of each family (all years without `academicYearId`). */
export async function standingsOf(q: Q, familyIds: readonly Id[], asOf: IsoDate, academicYearId?: Id): Promise<Map<Id, AccountStanding>> {
  const families = await loadFamilies(q, [...new Set(familyIds)]);
  return new Map(families.map((f) => [f.account.id, familyStanding(summariesOf(f, asOf, academicYearId))]));
}

/* ---------- sibling-discount alerts (DEC-027) ---------- */

/** The child's active yearly fee charges on this family account. */
export async function childFeeCharges(q: Q, familyId: Id, studentId: Id, academicYearId: Id): Promise<Charge[]> {
  return (
    await q.selectFrom("charges").selectAll()
      .where("familyAccountId", "=", familyId)
      .where("studentId", "=", studentId)
      .where("academicYearId", "=", academicYearId)
      .where("kind", "=", "fee")
      .where("lifecycle", "=", "active")
      .orderBy("createdAt").orderBy("id")
      .execute()
  ).map(chargeOf);
}

export type Alert = { studentId: Id; presetId: Id; order: number };

/** Open alerts of the family in a year, ordered by rank. */
export async function familyAlerts(q: Q, familyId: Id, guardianId: Id, academicYearId: Id): Promise<Alert[]> {
  const ranks: SiblingRank[] = await siblingRanksOf(q, guardianId, academicYearId);
  if (ranks.length === 0) return [];
  const presets = (await q.selectFrom("discountPresets").selectAll().orderBy("createdAt").orderBy("id").execute()).map(presetOf);
  const children = [];
  for (const r of ranks) {
    const charges = await childFeeCharges(q, familyId, r.studentId, academicYearId);
    const applied = charges.length
      ? liveAdjustments(
          (await q.selectFrom("chargeAdjustments").selectAll().where("chargeId", "in", charges.map((c) => c.id)).execute()).map(adjustmentOf),
        ).filter((a) => a.presetId !== null)
      : [];
    children.push({ ...r, currency: charges[0]?.currency ?? null, appliedPresetIds: applied.map((a) => a.presetId ?? "") });
  }
  const dismissals = await q.selectFrom("discountSuggestionDismissals")
    .select(["studentId", "presetId"])
    // By the child: a suggestion once ignored stays so under another payer.
    .where("studentId", "in", ranks.map((r) => r.studentId))
    .where("academicYearId", "=", academicYearId)
    .execute();
  return siblingDiscountAlerts(children, presets, (await financePolicyOf(q)).siblingOrderBy, dismissals);
}
