import type {
  DiscountAlert,
  FamilyFilter,
  IsoDate,
  Charge,
  ChargeView,
  CurrencyCode,
  FamilyAccount,
  FamilyChild,
  FamilyDetail,
  FamilyListItem,
  FamilyLogEntry,
  FamilySchedule,
  Id,
  MonthCollection,
  MonthCollectionRow,
  PaymentDraft,
  PaymentListItem,
  ReceiptView,
  ShareSummary,
  StudentAccount,
  StudentFeesDraft,
  FamilyFeesDraft,
} from "@/shared/schemas";
import { forbidden, notFound, validation } from "@/shared/errors";
import { offeredMethods } from "@/shared/bankak";
import { monthBounds, monthDue, monthRow, sortMonthRows } from "@/shared/monthCollection";
import { writeAudit } from "@/mocks/ops/audit";
import { allows, can, type AccessFilter } from "@/shared/permissions";
import { matchesNameSearch, matchesSearch } from "@/shared/text";
import { looksLikePhone, phoneMatchesQuery } from "@/shared/phone";
import { withoutGuardianIdentity } from "@/shared/identity";
import { isModuleEnabled } from "@/shared/modules";
import {
  balanceOfCharge,
  chargeStatus,
  familyStanding,
  netOfCharge,
  paidOnCharge,
  scheduleStatus,
  siblingOrder,
  suggestDiscounts,
} from "@/shared/finance";
import { money } from "@/shared/money";
import { adjustmentKindLabels, guardianRelationLabels } from "@/shared/labels";
import {
  approvePayment,
  cancelPayment,
  createPayment,
  payrollDeductionAllowed,
  refundPayment,
} from "@/mocks/ops/payments";
import {
  addDiscount,
  addOpeningBalance,
  applyWithdrawalWaiver,
  cancelCharge,
  changePayer,
  chargeOrThrow,
  childrenOfFamily,
  familyByGuardian,
  familyOfStudent,
  scheduleStartOf,
  familyOrThrow,
  familySummaries,
  ledgerOf,
  mayGrantDiscount,
  openChargesOf,
  creditOf,
  paymentAmountMinor,
  paymentHeldMinor,
  paymentRefundedMinor,
  payerGuardianId,
  saveSchedule,
  scheduleOf,
  setStudentFees,
  settleFamily,
  yearNetPaid,
} from "@/mocks/ops/family";
import {
  applyPriceList,
  archiveDiscountPreset,
  archiveFeeItem,
  copyPriceList,
  priceListApplyRows,
  priceListOf,
  saveDiscountPreset,
  saveFeeItem,
  savePriceList,
  updateFinancePolicy,
  updateMessageTemplates,
} from "@/mocks/ops/financeSettings";
import {
  alertTargetCharge,
  applySuggestedDiscount,
  dismissSuggestedDiscount,
  familyDiscountAlerts,
  siblingRanks,
} from "@/mocks/ops/discountAlerts";
import { branchCurrency } from "@/mocks/ops/queries";
import { familyFeesDraft } from "@/mocks/ops/registerFamily";
import { paymentDayClosed } from "@/mocks/ops/cash";
import { firstNameOf } from "@/shared/names";
import type { MockDb } from "@/mocks/types";
import type {
  FamilyListParams,
  FinanceRepository,
  FinanceSettingsRepository,
  PublicReceiptsRepository,
} from "../contracts";
import { byNumber, byText, page, type Kernel } from "./kernel";

/* ---------- read-model builders ---------- */

function discountAlertViews(
  db: MockDb,
  alerts: { studentId: Id; presetId: Id; order: number }[],
): DiscountAlert[] {
  return alerts.map((a) => ({
    ...a,
    studentName: db.students.find((s) => s.id === a.studentId)?.fullName ?? "",
    presetName: db.discountPresets.find((p) => p.id === a.presetId)?.name ?? "",
  }));
}

function chargeView(db: MockDb, charge: Charge): ChargeView {
  const { adjustments, allocations } = ledgerOf(db, charge.familyAccountId);
  return {
    charge,
    adjustments: adjustments.filter((a) => a.chargeId === charge.id),
    status: chargeStatus(charge, adjustments, allocations),
    netMinor: netOfCharge(charge, adjustments),
    paidMinor: paidOnCharge(charge, allocations),
    remainingMinor:
      charge.lifecycle === "cancelled"
        ? 0
        : balanceOfCharge(charge, adjustments, allocations),
    feeItemName:
      db.feeItems.find((f) => f.id === charge.feeItemId)?.name ?? null,
  };
}

function sharesOf(views: readonly ChargeView[]): ShareSummary[] {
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

const byChargeOrder = (a: Charge, b: Charge) =>
  a.chargedOn.localeCompare(b.chargedOn) || a.id.localeCompare(b.id);

/** Branches a family touches: its children's enrollments and its charges. */
function familyBranches(db: MockDb, family: FamilyAccount): Set<Id> {
  const kids = new Set(childrenOfFamily(db, family));
  const out = new Set<Id>();
  for (const e of db.enrollments)
    if (kids.has(e.studentId)) out.add(e.branchId);
  for (const c of db.charges)
    if (c.familyAccountId === family.id) out.add(c.branchId);
  return out;
}

const seesFamily = (db: MockDb, family: FamilyAccount, f: AccessFilter) =>
  f.all ||
  [...familyBranches(db, family)].some((branchId) => allows(f, { branchId }));

function familyLog(db: MockDb, familyId: Id): FamilyLogEntry[] {
  const { charges, adjustments } = ledgerOf(db, familyId);
  const nameOf = (studentId: Id | null) =>
    studentId
      ? (db.students.find((s) => s.id === studentId)?.fullName ?? null)
      : null;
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
      description: `${adjustmentKindLabels[a.kind]}${a.percent !== null ? ` ${a.percent}%` : ""} على ${c.description}: ${a.reason}`,
      amountMinor: a.amountMinor,
      currency: c.currency,
      studentName: nameOf(c.studentId),
      reference: null,
    });
  }
  for (const p of db.payments) {
    if (p.familyAccountId !== familyId || p.status === "draft") continue;
    const amount = paymentAmountMinor(db, p.id);
    out.push({
      at: p.approvedAt ?? p.createdAt,
      date: p.receivedOn,
      kind: "payment",
      description: "إيصال",
      amountMinor: -amount,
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
        amountMinor: amount,
        currency: p.currency,
        studentName: null,
        reference: p.number,
      });
  }
  return out.sort(
    (a, b) => b.at.localeCompare(a.at) || b.date.localeCompare(a.date),
  );
}

/* ---------- finance ---------- */

/** The families list's status buttons (DEC-028); undefined = all. */
function matchesFamilyFilter(
  r: FamilyListItem,
  filter: FamilyFilter | undefined,
): boolean {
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

export function mockFinance(k: Kernel): FinanceRepository {
  const paymentOrThrow = (id: Id) => {
    const p = k.db().payments.find((x) => x.id === id);
    if (!p) throw notFound("الإيصال");
    return p;
  };

  /** A family the caller may see with `action` on fees. */
  const reachableFamily = (
    id: Id,
    action: "view" | "update" | "cancel" = "view",
  ) => {
    const db = k.db();
    const family = familyOrThrow(db, id);
    if (!seesFamily(db, family, k.access(action, "fees"))) throw forbidden();
    return family;
  };

  /**
   * The fees step for an enrolled student, or for one being registered
   * (`newChild`: ranked last by enrollment, by its birth date by age).
   */
  const feesDraft = (p: {
    academicYearId: Id;
    branchId: Id;
    sectionId: Id;
    studentId: Id | null;
    enrollmentId: Id | null;
    payerId: Id | null;
    newChild: { birthDate: IsoDate | null } | null;
  }): StudentFeesDraft => {
    const db = k.db();
    const today = k.today(p.branchId);
    const section = db.sections.find((s) => s.id === p.sectionId);
    const currency = branchCurrency(db, p.branchId);
    const prices = priceListOf(db, p.academicYearId, p.branchId).filter(
      (x) => x.gradeId === section?.gradeId && x.currency === currency,
    );
    const current = p.studentId
      ? db.charges.filter(
          (c) =>
            c.studentId === p.studentId &&
            c.academicYearId === p.academicYearId &&
            c.currency === currency &&
            c.kind === "fee" &&
            c.lifecycle === "active",
        )
      : [];
    const family = p.payerId ? (familyByGuardian(db, p.payerId) ?? null) : null;
    const guardian = db.guardians.find((g) => g.id === p.payerId);
    const orderBy = db.school.financePolicy.siblingOrderBy;
    const NEW_ID = "new-student";
    const selfId = p.studentId ?? NEW_ID;
    // The payer's children enrolled this year; this student ranked with them.
    const siblings = (
      family ? siblingRanks(db, family, p.academicYearId) : []
    ).filter((r) => r.studentId !== selfId);
    const self = db.students.find((x) => x.id === selfId);
    siblings.push(
      self
        ? {
            studentId: selfId,
            studentNumber: self.studentNumber,
            birthDate: self.birthDate,
            firstEnrolledOn:
              db.enrollments
                .filter((e) => e.studentId === selfId)
                .map((e) => e.startDate)
                .sort()[0] ?? today,
          }
        : {
            // Being registered: after every enrolled child by enrollment.
            studentId: NEW_ID,
            studentNumber: "￿",
            birthDate: p.newChild?.birthDate ?? "9999-12-31",
            firstEnrolledOn: "9999-12-31",
          },
    );
    const otherAlerts = family
      ? discountAlertViews(
          db,
          familyDiscountAlerts(db, family, p.academicYearId).filter(
            (a) => a.studentId !== selfId,
          ),
        )
      : [];
    const items = db.feeItems
      .filter(
        (f) =>
          f.archivedAt === null || current.some((c) => c.feeItemId === f.id),
      )
      .map((f) => ({
        feeItemId: f.id,
        name: f.name,
        kind: f.kind,
        priceMinor:
          prices.find((x) => x.feeItemId === f.id)?.amountMinor ?? null,
        currentMinor:
          current.find((c) => c.feeItemId === f.id)?.amountMinor ?? null,
      }));
    const schedule = family
      ? scheduleOf(db, family.id, p.academicYearId, currency)
      : undefined;
    const totals = family
      ? yearNetPaid(db, family.id, p.academicYearId, currency, today)
      : null;
    const studentNetMinor = current.reduce(
      (sum, c) =>
        sum +
        c.amountMinor +
        db.chargeAdjustments
          .filter((a) => a.chargeId === c.id)
          .reduce((t, a) => t + a.amountMinor, 0),
      0,
    );
    return {
      studentId: p.studentId,
      enrollmentId: p.enrollmentId,
      academicYearId: p.academicYearId,
      currency,
      items,
      suggestedPresetIds: suggestDiscounts(
        { children: siblings },
        { studentId: selfId, currency },
        db.discountPresets,
        orderBy,
      ),
      appliedPresetIds: [
        ...new Set(
          db.chargeAdjustments
            .filter(
              (a) =>
                a.presetId !== null && current.some((c) => c.id === a.chargeId),
            )
            .map((a) => a.presetId ?? ""),
        ),
      ],
      presets: db.discountPresets.filter((x) => x.archivedAt === null),
      defaultSchedule: db.school.financePolicy.defaultSchedule,
      siblingOrder: siblingOrder(siblings, selfId, orderBy),
      siblingOrderBy: orderBy,
      otherAlerts,
      hasSchedule: (schedule?.lines.length ?? 0) > 0,
      familySchedule:
        family && totals ? { lines: schedule?.lines ?? [], ...totals } : null,
      studentNetMinor,
      today,
      scheduleStart: scheduleStartOf(db, p.academicYearId, today),
      familyAccountId: family?.id ?? null,
      guardianName: guardian?.fullName ?? null,
      canGrantDiscount:
        can(k.actor().grants, "update", "fees", { branchId: p.branchId }) &&
        mayGrantDiscount(db, k.actor().user.id),
    };
  };

  /**
   * Families with a child the caller may see in the year, before the status
   * filter. The search matches any guardian of the children (payer or not)
   * by name or phone, and any child by name or number (DEC-028).
   */
  const familyRows = (
    params: Omit<FamilyListParams, "filter" | "sortBy" | "page" | "pageSize">,
  ): FamilyListItem[] => {
    const f = k.access("view", "fees");
    const db = k.db();
    const asOf = k.today(params.branchId);
    const yearId = params.academicYearId;
    const search = params.search?.trim() ?? "";
    const phoneSearch = looksLikePhone(search);
    const rows: FamilyListItem[] = [];
    for (const family of db.familyAccounts) {
      const guardian = db.guardians.find((g) => g.id === family.guardianId);
      if (!guardian) continue;
      const branches = familyBranches(db, family);
      if (!f.all && ![...branches].some((b) => allows(f, { branchId: b })))
        continue;
      const kids = new Set(childrenOfFamily(db, family));
      const yearKids = db.enrollments.filter(
        (e) => kids.has(e.studentId) && e.academicYearId === yearId,
      );
      const yearCharges = db.charges.filter(
        (c) => c.familyAccountId === family.id && c.academicYearId === yearId,
      );
      if (yearKids.length === 0 && yearCharges.length === 0) continue;
      if (
        params.branchId !== null &&
        !yearKids.some((e) => e.branchId === params.branchId) &&
        !yearCharges.some((c) => c.branchId === params.branchId)
      )
        continue;
      const yearKidIds = new Set(yearKids.map((e) => e.studentId));
      const children = db.students
        .filter((s) => yearKidIds.has(s.id))
        .sort((a, b) => a.birthDate.localeCompare(b.birthDate))
        .map((s) => ({ id: s.id, fullName: s.fullName }));
      let matchedVia: string | null = null;
      if (search) {
        const phoneOf = (g: { phone: string; altPhone: string | null }) =>
          phoneSearch &&
          [g.phone, g.altPhone].some((p) => p && phoneMatchesQuery(p, search));
        const kidRows = db.students.filter((s) => kids.has(s.id));
        const payerHit =
          matchesNameSearch(search, guardian.fullName) || phoneOf(guardian);
        const kidHit = kidRows.some(
          (s) =>
            matchesNameSearch(search, s.fullName) ||
            s.studentNumber.toLowerCase().includes(search.toLowerCase()),
        );
        if (!payerHit && !kidHit) {
          const other = db.studentGuardians
            .filter(
              (l) => kids.has(l.studentId) && l.guardianId !== guardian.id,
            )
            .map((l) => ({
              link: l,
              g: db.guardians.find((x) => x.id === l.guardianId),
            }))
            .find(
              ({ g }) =>
                g !== undefined &&
                (matchesNameSearch(search, g.fullName) || phoneOf(g)),
            );
          if (!other?.g) continue;
          matchedVia = `${guardianRelationLabels[other.link.relation]}: ${other.g.fullName}`;
        }
      }
      const summaries = familySummaries(db, family.id, asOf, yearId);
      rows.push({
        familyAccountId: family.id,
        guardianId: guardian.id,
        guardianName: guardian.fullName,
        guardianPhone: guardian.phone,
        childrenCount: children.length,
        children,
        matchedVia,
        summaries,
        standing: familyStanding(summaries),
        hasSchedule: summaries.some((x) => x.hasSchedule),
        lastPaymentOn:
          db.payments
            .filter((p) => p.familyAccountId === family.id && p.status === "approved")
            .map((p) => p.receivedOn)
            .sort()
            .at(-1) ?? null,
      });
    }
    return rows;
  };

  const currentEnrollmentBranch = (db: MockDb, studentId: Id) =>
    [...db.enrollments.filter((e) => e.studentId === studentId)].sort(
      (a, b) =>
        Number(b.status === "active") - Number(a.status === "active") ||
        b.startDate.localeCompare(a.startDate),
    )[0]?.branchId ?? null;

  return {
    getStudentAccount: (studentId, academicYearId) =>
      k.run((): StudentAccount => {
        const db = k.db();
        const student = db.students.find((s) => s.id === studentId);
        if (!student) throw notFound("الطالب");
        const { grants } = k.actor();
        const allowed = db.enrollments.some(
          (e) =>
            e.studentId === studentId &&
            can(grants, "view", "fees", { branchId: e.branchId }),
        );
        if (!allowed) throw forbidden();
        const asOf = k.today(currentEnrollmentBranch(db, studentId));
        const family = familyOfStudent(db, studentId) ?? null;
        const guardian = db.guardians.find(
          (g) => g.id === payerGuardianId(db, studentId),
        );
        // The student's charges, wherever they are (a payer change leaves
        // the paid part in the old account).
        const views = db.charges
          .filter(
            (c) =>
              c.studentId === studentId && c.academicYearId === academicYearId,
          )
          .sort(byChargeOrder)
          .map((c) => chargeView(db, c));
        return {
          studentId,
          familyAccountId: family?.id ?? null,
          guardianName: guardian?.fullName ?? null,
          asOf,
          shares: sharesOf(views),
          charges: views,
          standing: family
            ? familyStanding(
                familySummaries(db, family.id, asOf, academicYearId),
              )
            : "none",
        };
      }),

    listFamilies: (params) =>
      k.run(() => {
        const rows = familyRows(params).filter((r) =>
          matchesFamilyFilter(r, params.filter),
        );
        const total = (
          r: FamilyListItem,
          key: "remainingMinor" | "overdueMinor",
        ) => r.summaries.reduce((s, x) => s + x[key], 0);
        return page(
          rows,
          { sortBy: "guardianName", ...params },
          {
            guardianName: byText((r) => r.guardianName),
            remaining: byNumber((r) => total(r, "remainingMinor")),
            overdue: byNumber((r) => total(r, "overdueMinor")),
          },
        );
      }),

    countFamilies: (params) =>
      k.run(() => {
        const rows = familyRows(params);
        const count = (f: FamilyFilter | undefined) =>
          rows.filter((r) => matchesFamilyFilter(r, f)).length;
        return {
          all: rows.length,
          overdue: count("overdue"),
          remaining: count("remaining"),
          paid: count("paid"),
        };
      }),

    monthCollection: (params) =>
      k.run((): MonthCollection => {
        const f = k.access("view", "fees");
        const db = k.db();
        const asOf = k.today(params.branchId);
        const { from, to } = monthBounds(asOf);
        const rows: MonthCollectionRow[] = [];
        for (const family of db.familyAccounts) {
          const guardian = db.guardians.find((g) => g.id === family.guardianId);
          if (!guardian) continue;
          const branches = familyBranches(db, family);
          if (!f.all && ![...branches].some((b) => allows(f, { branchId: b })))
            continue;
          if (params.branchId !== null && !branches.has(params.branchId))
            continue;
          const kids = new Set(childrenOfFamily(db, family));
          const childrenCount = db.enrollments.filter(
            (e) =>
              kids.has(e.studentId) &&
              e.academicYearId === params.academicYearId &&
              e.status === "active",
          ).length;
          const reminders = db.auditLogs
            .filter(
              (a) => a.action === "family.remind" && a.entityId === family.id,
            )
            .sort((a, b) => b.at.localeCompare(a.at));
          const last = reminders[0];
          const lastBy = last
            ? (db.users.find((u) => u.id === last.actorId)?.fullName ?? null)
            : null;
          for (const schedule of db.paymentSchedules) {
            if (
              schedule.familyAccountId !== family.id ||
              schedule.academicYearId !== params.academicYearId ||
              schedule.lines.length === 0
            )
              continue;
            const { netMinor, paidMinor } = yearNetPaid(
              db,
              family.id,
              params.academicYearId,
              schedule.currency,
              asOf,
            );
            const row = monthRow({
              familyAccountId: family.id,
              currency: schedule.currency,
              guardianName: guardian.fullName,
              guardianPhone: guardian.phone,
              childrenCount,
              due: monthDue(schedule.lines, netMinor, paidMinor, asOf),
              lastReminderAt: last?.at ?? null,
              lastReminderByName: lastBy,
            });
            if (row) rows.push(row);
          }
        }
        return { today: asOf, from, to, rows: sortMonthRows(rows) };
      }),

    recordReminder: (familyAccountId) =>
      k.run(() => {
        const family = reachableFamily(familyAccountId);
        const db = k.db();
        const branchId = [...familyBranches(db, family)][0] ?? null;
        return k.transaction(() => {
          const ctx = k.opContext(branchId);
          writeAudit(ctx, {
            action: "family.remind",
            entityType: "family_account",
            entityId: family.id,
            branchId,
            after: { channel: "whatsapp" },
          });
          return { at: ctx.now };
        });
      }),

    familyOfGuardian: (guardianId) =>
      k.run(() => {
        const db = k.db();
        const f = k.access("view", "fees");
        // Their own account when they pay, else their children's payers'.
        const own = familyByGuardian(db, guardianId);
        const childIds = db.studentGuardians
          .filter((l) => l.guardianId === guardianId)
          .map((l) => l.studentId);
        const payers = new Set(
          [
            own?.guardianId,
            ...childIds.map((sid) => payerGuardianId(db, sid)),
          ].filter((x): x is Id => typeof x === "string"),
        );
        return [...payers]
          .map((gid) => familyByGuardian(db, gid))
          .filter(
            (fam): fam is FamilyAccount =>
              fam !== undefined && seesFamily(db, fam, f),
          )
          .map((fam) => ({
            familyAccountId: fam.id,
            guardianName:
              db.guardians.find((g) => g.id === fam.guardianId)?.fullName ?? "",
          }));
      }),

    getFamily: (id, academicYearId) =>
      k.run((): FamilyDetail => {
        const family = reachableFamily(id);
        const db = k.db();
        const { grants } = k.actor();
        const guardian = db.guardians.find((g) => g.id === family.guardianId);
        if (!guardian) throw notFound("ولي الأمر");
        const studentsView = k.access("view", "students");
        const asOf = k.today(null);
        const yearCharges = db.charges
          .filter(
            (c) =>
              c.familyAccountId === family.id &&
              c.academicYearId === academicYearId,
          )
          .sort(byChargeOrder);

        // Children: the payer's students with an enrollment this year (or a
        // charge on this account), only those the caller may see.
        const kidIds = new Set([
          ...childrenOfFamily(db, family),
          ...yearCharges
            .map((c) => c.studentId)
            .filter((x): x is Id => x !== null),
        ]);
        const children: FamilyChild[] = [];
        for (const sid of kidIds) {
          const st = db.students.find((s) => s.id === sid);
          if (!st) continue;
          const enrollments = db.enrollments
            .filter(
              (e) => e.studentId === sid && e.academicYearId === academicYearId,
            )
            .sort(
              (a, b) =>
                Number(b.status === "active") - Number(a.status === "active") ||
                b.startDate.localeCompare(a.startDate),
            );
          const enr = enrollments[0];
          const charges = yearCharges.filter((c) => c.studentId === sid);
          if (!enr && charges.length === 0) continue;
          if (
            !db.enrollments.some(
              (e) =>
                e.studentId === sid &&
                allows(studentsView, {
                  branchId: e.branchId,
                  sectionId: e.sectionId,
                }),
            )
          )
            continue;
          const section = db.sections.find((s) => s.id === enr?.sectionId);
          const views = charges.map((c) => chargeView(db, c));
          children.push({
            id: st.id,
            studentNumber: st.studentNumber,
            fullName: st.fullName,
            status: st.status,
            birthDate: st.birthDate,
            branchName:
              db.branches.find((b) => b.id === enr?.branchId)?.name ?? null,
            gradeName:
              db.grades.find((g) => g.id === section?.gradeId)?.name ?? null,
            sectionName: section?.name ?? null,
            enrollmentStatus: enr?.status ?? null,
            shares: sharesOf(views),
            charges: views,
          });
        }
        children.sort((a, b) => a.birthDate.localeCompare(b.birthDate));

        const summaries = familySummaries(db, family.id, asOf, academicYearId);
        const currencies = [
          ...new Set(yearCharges.map((c) => c.currency)),
        ].sort();
        const schedules: FamilySchedule[] = currencies.map((currency) => {
          const schedule =
            scheduleOf(db, family.id, academicYearId, currency) ?? null;
          const { netMinor, paidMinor } = yearNetPaid(
            db,
            family.id,
            academicYearId,
            currency,
            asOf,
          );
          const st = scheduleStatus(
            schedule?.lines ?? [],
            netMinor,
            paidMinor,
            asOf,
          );
          return {
            currency,
            schedule,
            lines: st.lines,
            netMinor,
            paidMinor,
            unscheduledMinor:
              schedule && schedule.lines.length > 0
                ? Math.max(0, netMinor - st.scheduledMinor)
                : 0,
            overdueMinor:
              schedule && schedule.lines.length > 0 ? st.overdueMinor : 0,
          };
        });

        const branches = [...familyBranches(db, family)];
        const may = (action: "update" | "cancel") =>
          branches.some((branchId) =>
            can(grants, action, "fees", { branchId }),
          );
        const payMay = (action: "create" | "cancel" | "refund") =>
          branches.some((branchId) =>
            can(grants, action, "payments", { branchId }),
          );
        const payments = db.payments
          .filter((p) => p.familyAccountId === family.id)
          .sort((a, b) => b.receivedOn.localeCompare(a.receivedOn))
          .map((payment) => ({
            payment,
            lines: db.paymentLines.filter((l) => l.paymentId === payment.id),
            allocations: db.paymentAllocations.filter(
              (a) => a.paymentId === payment.id,
            ),
            amountMinor: paymentAmountMinor(db, payment.id),
            refundedMinor: paymentRefundedMinor(db, payment.id),
          }));
        const branchMay = (
          action: "view" | "update",
          resource: "guardians" | "student_identity",
        ) =>
          branches.some((branchId) =>
            can(grants, action, resource, { branchId }),
          );
        const identityShown =
          isModuleEnabled(db.school.enabledModules, "identity") &&
          branchMay("view", "student_identity");
        const others = new Map<Id, FamilyDetail["otherGuardians"][number]>();
        if (branchMay("view", "guardians")) {
          for (const c of children) {
            for (const l of db.studentGuardians) {
              if (l.studentId !== c.id || l.guardianId === family.guardianId)
                continue;
              const g = db.guardians.find((x) => x.id === l.guardianId);
              if (!g) continue;
              const row = others.get(g.id) ?? {
                guardianId: g.id,
                fullName: g.fullName,
                phone: g.phone,
                relation: l.relation,
                childNames: [],
              };
              row.childNames.push(c.fullName);
              others.set(g.id, row);
            }
          }
        }
        return {
          account: family,
          guardian: identityShown
            ? guardian
            : withoutGuardianIdentity(guardian),
          asOf,
          academicYearId,
          children,
          openingBalances: yearCharges
            .filter((c) => c.kind === "opening_balance")
            .map((c) => chargeView(db, c)),
          summaries,
          standing: familyStanding(summaries),
          schedules,
          payments,
          log: familyLog(db, family.id),
          can: {
            grantDiscount:
              may("update") && mayGrantDiscount(db, k.actor().user.id),
            cancelCharge: may("cancel"),
            editSchedule: may("update"),
            openingBalance:
              may("update") && db.school.financePolicy.allowOpeningBalance,
            receivePayment: payMay("create"),
            cancelPayment: payMay("cancel"),
            refundPayment:
              payMay("refund") &&
              db.school.financePolicy.refundPolicy === "manual",
          },
          refundPolicy: db.school.financePolicy.refundPolicy,
          siblingOrderBy: db.school.financePolicy.siblingOrderBy,
          otherGuardians: [...others.values()],
          canEditGuardian: branchMay("update", "guardians"),
          discountAlerts: discountAlertViews(
            db,
            familyDiscountAlerts(db, family, academicYearId).filter((a) =>
              children.some((c) => c.id === a.studentId),
            ),
          ),
        };
      }),

    getStudentFeesDraft: (studentId, academicYearId) =>
      k.run((): StudentFeesDraft => {
        const db = k.db();
        const enr = [...db.enrollments]
          .filter(
            (e) =>
              e.studentId === studentId && e.academicYearId === academicYearId,
          )
          .sort(
            (a, b) =>
              Number(b.status === "active") - Number(a.status === "active") ||
              b.startDate.localeCompare(a.startDate),
          )[0];
        if (!enr || enr.status !== "active")
          throw notFound("تسجيل فعّال للطالب في هذا العام");
        k.require("view", "fees", { branchId: enr.branchId });
        return feesDraft({
          academicYearId: enr.academicYearId,
          branchId: enr.branchId,
          sectionId: enr.sectionId,
          studentId: enr.studentId,
          enrollmentId: enr.id,
          payerId: payerGuardianId(db, enr.studentId),
          newChild: null,
        });
      }),

    previewRegistrationFees: (params) =>
      k.run((): StudentFeesDraft => {
        const db = k.db();
        const section = db.sections.find((s) => s.id === params.sectionId);
        if (!section || section.academicYearId !== params.academicYearId)
          throw notFound("الشعبة");
        k.require("view", "fees", { branchId: section.branchId });
        return feesDraft({
          academicYearId: params.academicYearId,
          branchId: section.branchId,
          sectionId: section.id,
          studentId: null,
          enrollmentId: null,
          payerId: params.payerGuardianId,
          newChild: { birthDate: params.birthDate },
        });
      }),

    previewFamilyFees: (params) =>
      k.run((): FamilyFeesDraft => {
        const db = k.db();
        const sections = params.children.map((c) =>
          db.sections.find((s) => s.id === c.sectionId),
        );
        const first = sections[0];
        if (!first || sections.some((s) => s?.academicYearId !== params.academicYearId))
          throw notFound("الشعبة");
        if (sections.some((s) => s?.branchId !== first.branchId))
          throw validation(
            "سجّل الأبناء في فرع واحد وعام واحد في المرة الواحدة",
          );
        k.require("view", "fees", { branchId: first.branchId });
        return familyFeesDraft(db, {
          params,
          academicYearId: params.academicYearId,
          branchId: first.branchId,
          today: k.today(first.branchId),
          canGrantDiscount:
            can(k.actor().grants, "update", "fees", {
              branchId: first.branchId,
            }) && mayGrantDiscount(db, k.actor().user.id),
        });
      }),

    setStudentFees: (input) =>
      k.run(() => {
        const enr = k.db().enrollments.find((e) => e.id === input.enrollmentId);
        if (!enr) throw notFound("تسجيل الطالب");
        k.require("update", "fees", { branchId: enr.branchId });
        const { familyAccountId } = k.transaction(() =>
          setStudentFees(k.opContext(enr.branchId), input),
        );
        return { familyAccountId };
      }),

    addDiscount: (input) =>
      k.run(() => {
        const { branchId } = chargeOrThrow(k.db(), input.chargeId);
        k.require("update", "fees", { branchId });
        return k.transaction(() => addDiscount(k.opContext(branchId), input));
      }),

    applySuggestedDiscount: (input) =>
      k.run(() => {
        const { branchId } = alertTargetCharge(k.db(), input);
        k.require("update", "fees", { branchId });
        return k.transaction(() =>
          applySuggestedDiscount(k.opContext(branchId), input),
        );
      }),

    dismissSuggestedDiscount: (input) =>
      k.run(() => {
        const { branchId } = alertTargetCharge(k.db(), input);
        k.require("update", "fees", { branchId });
        k.transaction(() =>
          dismissSuggestedDiscount(k.opContext(branchId), input),
        );
      }),

    cancelCharge: (id, input) =>
      k.run(() => {
        const { branchId } = chargeOrThrow(k.db(), id);
        k.require("cancel", "fees", { branchId });
        return k.transaction(() =>
          cancelCharge(k.opContext(branchId), id, input),
        );
      }),

    saveSchedule: (input) =>
      k.run(() => {
        reachableFamily(input.familyAccountId, "update");
        return k.transaction(() => saveSchedule(k.opContext(null), input));
      }),

    addOpeningBalance: (input) =>
      k.run(() => {
        k.require("update", "fees", { branchId: input.branchId });
        reachableFamily(input.familyAccountId, "update");
        const db = k.db();
        const year = db.academicYears.find(
          (y) => y.isCurrent && y.archivedAt === null,
        );
        if (!year) throw validation("لا يوجد عام دراسي حالي");
        return k.transaction(() =>
          addOpeningBalance(k.opContext(input.branchId), input, year.id),
        );
      }),

    changePayer: (studentId, input) =>
      k.run(() => {
        const db = k.db();
        const branchId = currentEnrollmentBranch(db, studentId);
        const target = { branchId: branchId ?? undefined };
        k.require("update", "students", target);
        k.require("update", "guardians", target);
        k.require("update", "fees", target);
        k.transaction(() =>
          changePayer(k.opContext(branchId), studentId, input, branchId),
        );
      }),

    applyWithdrawalWaiver: (enrollmentId) =>
      k.run(() => {
        const db = k.db();
        const enr = db.enrollments.find((e) => e.id === enrollmentId);
        if (!enr) throw notFound("تسجيل الطالب");
        if (enr.status !== "withdrawn") throw validation("الطالب ليس منسحباً");
        if (db.school.financePolicy.withdrawalPolicy !== "waive_unpaid")
          throw validation(
            "سياسة الانسحاب الحالية تُبقي المتبقي على ولي الأمر الدافع",
          );
        k.require("cancel", "fees", { branchId: enr.branchId });
        k.transaction(() => {
          const ctx = k.opContext(enr.branchId);
          const { waived } = applyWithdrawalWaiver(ctx, enr);
          if (waived.length === 0) throw validation("لا متبقي لإعفائه");
          for (const key of new Set(
            db.charges
              .filter(
                (c) =>
                  c.studentId === enr.studentId &&
                  c.academicYearId === enr.academicYearId,
              )
              .map((c) => `${c.familyAccountId}|${c.currency}`),
          )) {
            const [familyId = "", currency = ""] = key.split("|");
            settleFamily(ctx, familyId, currency);
          }
        });
      }),

    listDiscountPresets: () =>
      k.run(() => {
        k.access("view", "fees");
        return k.db().discountPresets.filter((p) => p.archivedAt === null);
      }),

    previewPriceListApply: ({ academicYearId, branchId }) =>
      k.run(() => {
        const f = k.access("view", "fees");
        const db = k.db();
        const ids = new Set(
          db.branches
            .filter(
              (b) =>
                allows(f, { branchId: b.id }) &&
                (branchId === null || b.id === branchId),
            )
            .map((b) => b.id),
        );
        return priceListApplyRows(db, academicYearId, ids);
      }),

    applyPriceList: (input) =>
      k.run(() => {
        const f = k.access("update", "fees");
        const db = k.db();
        const ids = new Set(
          db.branches
            .filter((b) => allows(f, { branchId: b.id }))
            .map((b) => b.id),
        );
        return k.transaction(() =>
          applyPriceList(k.opContext(null), input, ids),
        );
      }),

    listPayments: (params) =>
      k.run(() => {
        const f = k.access("view", "payments");
        const db = k.db();
        const userName = (id: Id | null) =>
          db.users.find((u) => u.id === id)?.fullName ?? "—";
        const visible = db.payments.filter(
          (p) =>
            p.status !== "draft" &&
            allows(f, { branchId: p.branchId }) &&
            (params.branchId === null || p.branchId === params.branchId),
        );
        const receivers = new Map<Id, string>();
        for (const p of visible)
          if (p.approvedBy) receivers.set(p.approvedBy, userName(p.approvedBy));
        const rows: PaymentListItem[] = visible
          .filter(
            (p) =>
              (!params.status || p.status === params.status) &&
              (!params.familyAccountId ||
                p.familyAccountId === params.familyAccountId) &&
              (!params.from || p.receivedOn >= params.from) &&
              (!params.to || p.receivedOn <= params.to) &&
              (!params.receivedBy || p.approvedBy === params.receivedBy),
          )
          .map((p) => {
            const family = db.familyAccounts.find(
              (x) => x.id === p.familyAccountId,
            );
            const guardian = db.guardians.find(
              (g) => g.id === family?.guardianId,
            );
            const lines = db.paymentLines.filter((l) => l.paymentId === p.id);
            return {
              ...p,
              payerName: guardian?.fullName ?? "",
              total: money(paymentAmountMinor(db, p.id), p.currency),
              methods: [...new Set(lines.map((l) => l.method))],
              receivedByName: userName(p.approvedBy),
              refundedMinor: paymentRefundedMinor(db, p.id),
            };
          })
          .filter(
            (p) =>
              (!params.method || p.methods.includes(params.method)) &&
              matchesSearch(params.search ?? "", p.payerName, p.number),
          );
        const totals = new Map<
          string,
          { currency: string; amountMinor: number; count: number }
        >();
        for (const p of rows) {
          if (p.status === "cancelled") continue;
          const t = totals.get(p.currency) ?? {
            currency: p.currency,
            amountMinor: 0,
            count: 0,
          };
          t.amountMinor += p.total.amountMinor - p.refundedMinor;
          t.count += 1;
          totals.set(p.currency, t);
        }
        return {
          ...page(
            rows,
            { sortBy: "receivedOn", sortDir: "desc", ...params },
            {
              receivedOn: byText(
                (p) => p.receivedOn + (p.approvedAt ?? p.createdAt),
              ),
              number: byText((p) => p.number),
            },
          ),
          totals: [...totals.values()].sort((a, b) =>
            a.currency.localeCompare(b.currency),
          ),
          receivers: [...receivers.entries()]
            .map(([id, name]) => ({ id, name }))
            .sort((a, b) => a.name.localeCompare(b.name, "ar")),
        };
      }),

    getPaymentDraft: (familyAccountId, academicYearId, branchId) =>
      k.run((): PaymentDraft => {
        const { grants } = k.require("create", "payments", { branchId });
        const family = reachableFamily(familyAccountId);
        const db = k.db();
        const guardian = db.guardians.find((g) => g.id === family.guardianId);
        if (!guardian) throw notFound("ولي الأمر");
        const today = k.today(branchId);
        const summaries = familySummaries(
          db,
          family.id,
          today,
          academicYearId,
        );
        const boxes = db.cashboxes.filter(
          (c) => c.branchId === branchId && c.archivedAt === null,
        );
        const currencies = [...new Set(boxes.map((c) => c.currency))].sort();
        const options = currencies.map((currency) => {
          const summary = summaries.find((x) => x.currency === currency);
          const remainingMinor = openChargesOf(db, family.id, currency).reduce(
            (sum, c) => sum + Math.max(0, c.balanceMinor),
            0,
          );
          let nextDue: PaymentDraft["options"][number]["nextDue"] = null;
          const schedule = scheduleOf(db, family.id, academicYearId, currency);
          if (schedule && schedule.lines.length > 0) {
            const { netMinor, paidMinor } = yearNetPaid(
              db,
              family.id,
              academicYearId,
              currency,
              today,
            );
            const line = scheduleStatus(
              schedule.lines,
              netMinor,
              paidMinor,
              today,
            ).lines.find((l) => l.remainingMinor > 0 && l.dueDate > today);
            if (line)
              nextDue = {
                dueDate: line.dueDate,
                amountMinor: line.remainingMinor,
              };
          }
          return {
            currency,
            cashboxes: boxes
              .filter((c) => c.currency === currency)
              .map((c) => ({
                id: c.id,
                name: c.name,
                methods: offeredMethods(c.methods),
              })),
            remainingMinor,
            overdueMinor: summary?.hasSchedule ? summary.overdueMinor : 0,
            hasSchedule: summary?.hasSchedule ?? false,
            nextDue,
            creditMinor: summary?.creditMinor ?? 0,
          };
        });
        return {
          familyAccountId: family.id,
          payerName: guardian.fullName,
          payerPhone: guardian.phone,
          branchId,
          today,
          options,
          payrollAllowed: payrollDeductionAllowed(db, family.id),
          canBackdate: can(grants, "backdate", "payments", { branchId }),
          refundPolicy: db.school.financePolicy.refundPolicy,
          lastBankakRate: db.school.financePolicy.lastBankakRate,
        };
      }),

    getReceipt: (id) =>
      k.run((): ReceiptView => {
        const payment = paymentOrThrow(id);
        const { grants } = k.require("view", "payments", {
          branchId: payment.branchId,
        });
        if (payment.status === "draft" || !payment.receipt)
          throw notFound("الإيصال");
        const db = k.db();
        const target = { branchId: payment.branchId };
        const refundedMinor = paymentRefundedMinor(db, payment.id);
        const family = familyOrThrow(db, payment.familyAccountId);
        const guardian = db.guardians.find((g) => g.id === family.guardianId);
        const remainingNowMinor = openChargesOf(
          db,
          family.id,
          payment.currency,
        ).reduce((sum, c) => sum + Math.max(0, c.balanceMinor), 0);
        const heldMinor = paymentHeldMinor(db, payment.id);
        // Cancelling first uses up the payer's credit, then reopens fees.
        const credit = creditOf(db, family.id).get(payment.currency) ?? 0;
        return {
          payment,
          refundedMinor,
          payerName: guardian?.fullName ?? payment.receipt.payer.fullName,
          payerPhone: guardian?.phone ?? payment.receipt.payer.phone,
          remainingNowMinor,
          remainingAfterCancelMinor:
            remainingNowMinor + Math.max(0, heldMinor - credit),
          heldMinor,
          verifyPath: payment.verificationToken
            ? `/r/${payment.verificationToken}`
            : null,
          dayClosed: paymentDayClosed(db, payment),
          can: {
            cancel:
              payment.status === "approved" &&
              refundedMinor === 0 &&
              can(grants, "cancel", "payments", target),
            cancelClosed: can(grants, "cancel_closed", "payments", target),
            refund:
              payment.status === "approved" &&
              db.school.financePolicy.refundPolicy === "manual" &&
              can(grants, "refund", "payments", target),
          },
        };
      }),

    createPayment: (input) =>
      k.run(() => {
        const box = k.db().cashboxes.find((c) => c.id === input.cashboxId);
        if (!box) throw notFound("الصندوق");
        k.require("create", "payments", { branchId: box.branchId });
        if (input.approve)
          k.require("approve", "payments", { branchId: box.branchId });
        reachableFamily(input.familyAccountId);
        // A repeat of a saved request (double click, retry) is answered
        // before the date check, which may have moved past midnight.
        const repeat = k
          .db()
          .payments.find((p) => p.idempotencyKey === input.idempotencyKey);
        if (!repeat && input.receivedOn < k.today(box.branchId))
          k.require("backdate", "payments", { branchId: box.branchId });
        return k.transaction(() =>
          createPayment(k.opContext(box.branchId), input),
        );
      }),

    approvePayment: (id) =>
      k.run(() => {
        const { branchId } = paymentOrThrow(id);
        k.require("approve", "payments", { branchId });
        return k.transaction(() => approvePayment(k.opContext(branchId), id));
      }),

    cancelPayment: (id, input) =>
      k.run(() => {
        const payment = paymentOrThrow(id);
        const { branchId } = payment;
        k.require("cancel", "payments", { branchId });
        // A closed day's receipt: only who may cancel after closing (DEC-031).
        if (paymentDayClosed(k.db(), payment))
          k.require("cancel_closed", "payments", { branchId });
        return k.transaction(() =>
          cancelPayment(k.opContext(branchId), id, input),
        );
      }),

    refundPayment: (id, input) =>
      k.run(() => {
        const { branchId } = paymentOrThrow(id);
        k.require("refund", "payments", { branchId });
        return k.transaction(() =>
          refundPayment(k.opContext(branchId), id, input),
        );
      }),
  };
}

/* ---------- public receipt check (/r/:token) ---------- */

/**
 * No session: anyone holding the QR may check the receipt. Only what proves
 * it is returned; the real server rate-limits this route.
 */
export function mockPublicReceipts(k: Kernel): PublicReceiptsRepository {
  return {
    verify: (token) =>
      k.run(() => {
        const db = k.db();
        const p =
          token.length >= 16
            ? db.payments.find((x) => x.verificationToken === token)
            : undefined;
        if (!p || !p.receipt || !p.number) throw notFound("الإيصال");
        return {
          status: p.status,
          schoolName: p.receipt.school.name,
          number: p.number,
          receivedOn: p.receivedOn,
          amount: money(p.receipt.amountMinor, p.currency),
          payerFirstName: firstNameOf(p.receipt.payer.fullName),
        };
      }),
  };
}

/* ---------- finance settings (owner) ---------- */

export function mockFinanceSettings(k: Kernel): FinanceSettingsRepository {
  const write = () => k.require("update", "finance_settings");
  return {
    get: () =>
      k.run(() => {
        const { grants } = k.actor();
        if (
          !can(grants, "view", "finance_settings") &&
          !can(grants, "view", "fees")
        )
          throw forbidden();
        const db = k.db();
        return {
          feeItems: db.feeItems,
          presets: db.discountPresets,
          policy: db.school.financePolicy,
          templates: db.school.messageTemplates,
          roles: db.roles.map((r) => ({ key: r.key, name: r.name })),
        };
      }),
    getPriceList: (academicYearId, branchId) =>
      k.run(() => {
        k.require("view", "finance_settings");
        return priceListOf(k.db(), academicYearId, branchId);
      }),
    savePriceList: (input) =>
      k.run(() => {
        write();
        return k.transaction(() =>
          savePriceList(k.opContext(input.branchId), input),
        );
      }),
    copyPriceList: (input) =>
      k.run(() => {
        write();
        return k.transaction(() =>
          copyPriceList(k.opContext(input.branchId), input),
        );
      }),
    saveFeeItem: (id, input) =>
      k.run(() => {
        write();
        return k.transaction(() => saveFeeItem(k.opContext(null), id, input));
      }),
    archiveFeeItem: (id) =>
      k.run(() => {
        write();
        return k.transaction(() => archiveFeeItem(k.opContext(null), id));
      }),
    saveDiscountPreset: (id, input) =>
      k.run(() => {
        write();
        return k.transaction(() =>
          saveDiscountPreset(k.opContext(null), id, input),
        );
      }),
    archiveDiscountPreset: (id) =>
      k.run(() => {
        write();
        return k.transaction(() =>
          archiveDiscountPreset(k.opContext(null), id),
        );
      }),
    updatePolicy: (policy) =>
      k.run(() => {
        write();
        return k.transaction(() =>
          updateFinancePolicy(k.opContext(null), policy),
        );
      }),
    updateMessageTemplates: (input) =>
      k.run(() => {
        write();
        return k.transaction(() =>
          updateMessageTemplates(k.opContext(null), input),
        );
      }),
  };
}

