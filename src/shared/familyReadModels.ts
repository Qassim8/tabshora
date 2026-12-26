/**
 * The read models of the family account (DEC-024..028), built from rows the
 * caller has already loaded and filtered by permission: the mock "database"
 * and the server feed the same functions.
 */
import {
  balanceOfCharge,
  chargeStatus,
  feeParts,
  liveAdjustments,
  netOfCharge,
  paidOnCharge,
  siblingOrder,
  suggestDiscounts,
  scheduleStatus,
  yearNetPaid,
  type AllocationLike,
  type SiblingRank,
} from "./finance";
import { adjustmentKindLabels, guardianRelationLabels } from "./labels";
import { isPayerNumberSearch } from "./payerNumber";
import { looksLikePhone, phoneMatchesQuery } from "./phone";
import { matchesNameSearch } from "./text";
import type {
  Charge,
  ChargeAdjustment,
  ChargeView,
  CurrencyCode,
  DiscountAlert,
  DiscountPreset,
  FamilyFilter,
  FamilyListItem,
  FamilyLogEntry,
  FamilySchedule,
  FeeItem,
  FinancePolicy,
  GuardianRelation,
  Id,
  IsoDate,
  Payment,
  PaymentSchedule,
  ShareSummary,
  SiblingOrderBy,
  StudentFeesDraft,
} from "./schemas";

export const byChargeOrder = (a: Charge, b: Charge) =>
  a.chargedOn.localeCompare(b.chargedOn) || a.id.localeCompare(b.id);

export function chargeView(
  charge: Charge,
  adjustments: readonly ChargeAdjustment[],
  allocations: readonly AllocationLike[],
  feeItemName: string | null,
  /** The students this family pays for now. */
  kidIds: ReadonlySet<Id>,
): ChargeView {
  const own = adjustments.filter((a) => a.chargeId === charge.id);
  return {
    charge,
    adjustments: own,
    status: chargeStatus(charge, own, allocations),
    netMinor: netOfCharge(charge, own),
    paidMinor: paidOnCharge(charge, allocations),
    remainingMinor: charge.lifecycle === "cancelled" ? 0 : balanceOfCharge(charge, own, allocations),
    feeItemName,
    frozen: charge.studentId !== null && !kidIds.has(charge.studentId),
  };
}

/** One student's money, per currency; cancelled charges are left out. */
export function sharesOf(views: readonly ChargeView[]): ShareSummary[] {
  const by = new Map<CurrencyCode, ShareSummary>();
  for (const v of views) {
    if (v.charge.lifecycle === "cancelled") continue;
    const s = by.get(v.charge.currency) ?? {
      currency: v.charge.currency,
      netMinor: 0,
      paidMinor: 0,
      remainingMinor: 0,
    };
    s.netMinor += v.netMinor;
    s.paidMinor += v.paidMinor;
    s.remainingMinor += v.remainingMinor;
    by.set(v.charge.currency, s);
  }
  return [...by.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

export type LogPayment = Pick<
  Payment,
  "status" | "createdAt" | "approvedAt" | "receivedOn" | "currency" | "number" | "cancelledAt" | "cancelReason"
> & { amountMinor: number };

/** Everything that happened to the family's balance, newest first. */
export function familyLog(
  charges: readonly Charge[],
  adjustments: readonly ChargeAdjustment[],
  payments: readonly LogPayment[],
  nameOf: (studentId: Id | null) => string | null,
): FamilyLogEntry[] {
  const out: FamilyLogEntry[] = [];
  for (const c of charges) {
    out.push({
      at: c.createdAt,
      date: c.chargedOn,
      kind: "charge",
      description: c.description,
      amountMinor: c.amountMinor,
      currency: c.currency,
      studentName: nameOf(c.studentId),
      reference: null,
    });
    if (c.lifecycle === "cancelled" && c.cancelledAt)
      out.push({
        at: c.cancelledAt,
        date: c.cancelledAt.slice(0, 10),
        kind: "charge_cancelled",
        description: `إلغاء: ${c.description}${c.cancelReason ? ` (${c.cancelReason})` : ""}`,
        amountMinor: -netOfCharge({ ...c, lifecycle: "active" }, adjustments),
        currency: c.currency,
        studentName: nameOf(c.studentId),
        reference: null,
      });
  }
  for (const a of adjustments) {
    const c = charges.find((x) => x.id === a.chargeId);
    if (!c) continue;
    out.push({
      at: a.createdAt,
      date: a.createdAt.slice(0, 10),
      kind: "adjustment",
      description: a.reversesAdjustmentId
        ? `إلغاء ${adjustmentKindLabels[a.kind]} على ${c.description}: ${a.reason}`
        : `${adjustmentKindLabels[a.kind]}${a.percent !== null ? ` ${a.percent}%` : ""} على ${c.description}: ${a.reason}`,
      amountMinor: a.amountMinor,
      currency: c.currency,
      studentName: nameOf(c.studentId),
      reference: null,
    });
  }
  for (const p of payments) {
    if (p.status === "draft") continue;
    out.push({
      at: p.approvedAt ?? p.createdAt,
      date: p.receivedOn,
      kind: "payment",
      description: "إيصال",
      amountMinor: -p.amountMinor,
      currency: p.currency,
      studentName: null,
      reference: p.number,
    });
    if (p.status === "cancelled" && p.cancelledAt)
      out.push({
        at: p.cancelledAt,
        date: p.cancelledAt.slice(0, 10),
        kind: "payment_cancelled",
        description: `إلغاء سند: ${p.cancelReason ?? ""}`,
        amountMinor: p.amountMinor,
        currency: p.currency,
        studentName: null,
        reference: p.number,
      });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at) || b.date.localeCompare(a.date));
}

/** The families list's status buttons (DEC-028); undefined = all. */
export function matchesFamilyFilter(r: FamilyListItem, filter: FamilyFilter | undefined): boolean {
  const remaining = r.summaries.some((s) => s.remainingMinor > 0);
  switch (filter) {
    case undefined:
      return true;
    case "overdue":
      return r.standing === "overdue";
    case "remaining":
      return remaining;
    case "paid":
      return r.standing === "paid";
    case "no_schedule":
      return !r.hasSchedule && remaining;
  }
}

type Person = { fullName: string; phone: string; altPhone: string | null };

/**
 * The search of the collection list (DEC-028): the payer by name, phone
 * or number (DEC-053), any child by name or number, else another guardian of the children, whose
 * name then says why the row is there.
 */
export function familySearch(
  search: string,
  payer: Person & { payerNumber: string },
  kids: readonly { fullName: string; studentNumber: string }[],
  others: readonly (Person & { relation: GuardianRelation })[],
): { hit: boolean; matchedVia: string | null } {
  if (!search) return { hit: true, matchedVia: null };
  const phoneSearch = looksLikePhone(search);
  const phoneOf = (g: Person) =>
    phoneSearch && [g.phone, g.altPhone].some((p) => p && phoneMatchesQuery(p, search));
  if (
    matchesNameSearch(search, payer.fullName) ||
    phoneOf(payer) ||
    isPayerNumberSearch(search, payer.payerNumber)
  )
    return { hit: true, matchedVia: null };
  const kidHit = kids.some(
    (s) =>
      matchesNameSearch(search, s.fullName) ||
      s.studentNumber.toLowerCase().includes(search.toLowerCase()),
  );
  if (kidHit) return { hit: true, matchedVia: null };
  const other = others.find((g) => matchesNameSearch(search, g.fullName) || phoneOf(g));
  return other
    ? { hit: true, matchedVia: `${guardianRelationLabels[other.relation]}: ${other.fullName}` }
    : { hit: false, matchedVia: null };
}

/** The payment dates of each currency of the year, with what is late on them. */
export function familySchedules(
  ledger: { charges: readonly Charge[]; adjustments: readonly ChargeAdjustment[]; allocations: readonly AllocationLike[] },
  schedules: readonly PaymentSchedule[],
  academicYearId: Id,
  asOf: IsoDate,
): FamilySchedule[] {
  const currencies = [
    ...new Set(ledger.charges.filter((c) => c.academicYearId === academicYearId).map((c) => c.currency)),
  ].sort();
  return currencies.map((currency) => {
    const schedule =
      schedules.find((s) => s.academicYearId === academicYearId && s.currency === currency) ?? null;
    const { netMinor, paidMinor } = yearNetPaid(
      { charges: [...ledger.charges], adjustments: [...ledger.adjustments], allocations: [...ledger.allocations] },
      academicYearId,
      currency,
      asOf,
    );
    const st = scheduleStatus(schedule?.lines ?? [], netMinor, paidMinor, asOf);
    const scheduled = schedule !== null && schedule.lines.length > 0;
    return {
      currency,
      schedule,
      lines: st.lines,
      netMinor,
      paidMinor,
      unscheduledMinor: scheduled ? Math.max(0, netMinor - st.scheduledMinor) : 0,
      overdueMinor: scheduled ? st.overdueMinor : 0,
    };
  });
}

/** Alerts with the names the screen shows. */
export const discountAlertViews = (
  alerts: readonly { studentId: Id; presetId: Id; order: number }[],
  studentName: (id: Id) => string,
  presetName: (id: Id) => string,
): DiscountAlert[] =>
  alerts.map((a) => ({ ...a, studentName: studentName(a.studentId), presetName: presetName(a.presetId) }));

export const NEW_STUDENT_ID = "new-student";

/** A student being registered ranks after every enrolled child by enrollment. */
export const newStudentRank = (birthDate: IsoDate | null): SiblingRank => ({
  studentId: NEW_STUDENT_ID,
  studentNumber: "￿",
  birthDate: birthDate ?? "9999-12-31",
  firstEnrolledOn: "9999-12-31",
});

export type FeesDraftFacts = {
  studentId: Id | null;
  enrollmentId: Id | null;
  academicYearId: Id;
  currency: CurrencyCode;
  /** Every fee item; archived ones show only when charged. */
  feeItems: readonly FeeItem[];
  /** The grade's prices in this currency. */
  prices: readonly { feeItemId: Id; amountMinor: number }[];
  /** The student's active yearly charges in this year and currency. */
  current: readonly Charge[];
  /** Adjustments of those charges. */
  adjustments: readonly ChargeAdjustment[];
  presets: readonly DiscountPreset[];
  /** Presets ignored for this student this year, or cancelled after being applied. */
  dismissedPresetIds: readonly Id[];
  policy: Pick<FinancePolicy, "siblingOrderBy" | "defaultSchedule">;
  /** The payer's enrolled children, this student included. */
  siblings: SiblingRank[];
  otherAlerts: DiscountAlert[];
  /** null = no family yet. */
  family: {
    id: Id;
    schedule: PaymentSchedule | undefined;
    netMinor: number;
    paidMinor: number;
  } | null;
  guardianName: string | null;
  today: IsoDate;
  scheduleStart: IsoDate;
  canGrantDiscount: boolean;
};

/** The fees step of one student: enrolled, or being registered. */
export function feesDraft(f: FeesDraftFacts): StudentFeesDraft {
  const selfId = f.studentId ?? NEW_STUDENT_ID;
  const orderBy: SiblingOrderBy = f.policy.siblingOrderBy;
  const { family } = f;
  return {
    studentId: f.studentId,
    enrollmentId: f.enrollmentId,
    academicYearId: f.academicYearId,
    currency: f.currency,
    items: f.feeItems
      .filter((x) => x.archivedAt === null || f.current.some((c) => c.feeItemId === x.id))
      .map((x) => {
        const matches = f.current.filter((c) => c.feeItemId === x.id);
        const { ownMinor, frozenMinor } = feeParts(matches, family?.id ?? null, f.adjustments);
        return {
          feeItemId: x.id,
          name: x.name,
          kind: x.kind,
          priceMinor: f.prices.find((p) => p.feeItemId === x.id)?.amountMinor ?? null,
          currentMinor: matches.length > 0 ? ownMinor + frozenMinor : null,
          frozenMinor,
        };
      }),
    suggestedPresetIds: suggestDiscounts(
      { children: f.siblings },
      { studentId: selfId, currency: f.currency },
      [...f.presets],
      orderBy,
    ).filter((id) => !f.dismissedPresetIds.includes(id)),
    appliedPresetIds: [
      ...new Set(
        liveAdjustments(f.adjustments)
          .filter((a) => a.presetId !== null && f.current.some((c) => c.id === a.chargeId))
          .map((a) => a.presetId ?? ""),
      ),
    ],
    presets: f.presets.filter((p) => p.archivedAt === null),
    defaultSchedule: f.policy.defaultSchedule,
    siblingOrder: siblingOrder(f.siblings, selfId, orderBy),
    siblingOrderBy: orderBy,
    otherAlerts: f.otherAlerts,
    hasSchedule: (family?.schedule?.lines.length ?? 0) > 0,
    familySchedule: family
      ? { lines: family.schedule?.lines ?? [], netMinor: family.netMinor, paidMinor: family.paidMinor }
      : null,
    studentNetMinor: f.current.reduce(
      (sum, c) =>
        sum + c.amountMinor + f.adjustments.filter((a) => a.chargeId === c.id).reduce((t, a) => t + a.amountMinor, 0),
      0,
    ),
    today: f.today,
    scheduleStart: f.scheduleStart,
    familyAccountId: family?.id ?? null,
    guardianName: f.guardianName,
    canGrantDiscount: f.canGrantDiscount,
  };
}
