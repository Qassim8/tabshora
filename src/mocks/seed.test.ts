import { describe, expect, it } from "vitest";
import type { z } from "zod";
import * as S from "@/shared/schemas";
import { balanceOfCharge } from "@/shared/finance";
import { buildSeed, SEED_TODAY } from "./seed";
import type { MockDb } from "./types";
import {
  childrenOfFamily,
  familyOfStudent,
  familySummaries,
  ledgerOf,
} from "./ops/family";

const seed = buildSeed();
const { db, scenarios: sc, users } = seed;

const tables: { [K in keyof MockDb]?: z.ZodType } = {
  currencies: S.Currency,
  branches: S.Branch,
  branchCurrencySettings: S.BranchCurrencySetting,
  exchangeRates: S.ExchangeRate,
  academicYears: S.AcademicYear,
  terms: S.Term,
  stages: S.Stage,
  grades: S.Grade,
  sections: S.Section,
  students: S.Student,
  guardians: S.Guardian,
  studentGuardians: S.StudentGuardian,
  studentSensitive: S.StudentSensitive,
  studentIdentity: S.StudentIdentity,
  enrollments: S.Enrollment,
  feeItems: S.FeeItem,
  familyAccounts: S.FamilyAccount,
  charges: S.Charge,
  priceListEntries: S.PriceListEntry,
  paymentSchedules: S.PaymentSchedule,
  discountPresets: S.DiscountPreset,
  chargeAdjustments: S.ChargeAdjustment,
  payments: S.Payment,
  paymentLines: S.PaymentLine,
  paymentAllocations: S.PaymentAllocation,
  cashboxes: S.Cashbox,
  cashMovements: S.CashMovement,
  expenseCategories: S.ExpenseCategory,
  expenses: S.Expense,
  canteenRevenues: S.CanteenRevenue,
  canteenPurchases: S.CanteenPurchase,
  cashDayClosings: S.CashDayClosing,
  attendanceSessions: S.AttendanceSession,
  attendanceRecords: S.AttendanceRecord,
  transportRoutes: S.TransportRoute,
  routeStops: S.RouteStop,
  transportSubscriptions: S.TransportSubscription,
  employees: S.Employee,
  teacherAssignments: S.TeacherAssignment,
  users: S.User,
  roles: S.Role,
  permissions: S.Permission,
  userRoles: S.UserRole,
  auditLogs: S.AuditLog,
};

const ids = <T extends { id: string }>(rows: T[]) =>
  new Set(rows.map((r) => r.id));

const chargesOf = (studentId: string) =>
  db.charges.filter((c) => c.studentId === studentId);
const accountOf = (studentId: string) => {
  const family = familyOfStudent(db, studentId);
  if (!family) throw new Error("no family");
  const charges = chargesOf(studentId);
  const { adjustments: adj, allocations: alloc } = ledgerOf(db, family.id);
  return { charges, adj, alloc, family };
};
const summaryOf = (familyId: string) =>
  familySummaries(db, familyId, SEED_TODAY, sc.currentYear);

describe("seed", () => {
  it("is deterministic", () => {
    expect(JSON.stringify(buildSeed().db)).toBe(JSON.stringify(db));
  });

  it("every row matches its Zod schema", () => {
    expect(S.SchoolSettings.safeParse(db.school).success).toBe(true);
    for (const [name, schema] of Object.entries(tables)) {
      const rows = db[name as keyof MockDb] as unknown[];
      for (const row of rows) {
        const res = schema.safeParse(row);
        if (!res.success) throw new Error(`${name}: ${res.error.message}`);
      }
    }
  });

  it("has unique ids across all tables", () => {
    const all: string[] = [];
    for (const name of Object.keys(tables)) {
      for (const row of db[name as keyof MockDb] as { id?: string }[]) {
        if (row.id) all.push(row.id);
      }
    }
    expect(new Set(all).size).toBe(all.length);
  });

  it("keeps foreign keys valid", () => {
    const branchIds = ids(db.branches);
    const studentIds = ids(db.students);
    const sectionIds = ids(db.sections);
    const chargeIds = ids(db.charges);
    const familyIds = ids(db.familyAccounts);
    for (const c of db.charges)
      expect(familyIds.has(c.familyAccountId)).toBe(true);
    for (const p of db.payments)
      expect(familyIds.has(p.familyAccountId)).toBe(true);
    for (const sch of db.paymentSchedules)
      expect(familyIds.has(sch.familyAccountId)).toBe(true);
    const paymentIds = ids(db.payments);
    const userIds = ids(db.users);
    for (const e of db.enrollments) {
      expect(studentIds.has(e.studentId)).toBe(true);
      expect(sectionIds.has(e.sectionId)).toBe(true);
      expect(branchIds.has(e.branchId)).toBe(true);
      expect(db.sections.find((s) => s.id === e.sectionId)?.branchId).toBe(
        e.branchId,
      );
    }
    for (const sg of db.studentGuardians) {
      expect(studentIds.has(sg.studentId)).toBe(true);
      expect(ids(db.guardians).has(sg.guardianId)).toBe(true);
    }
    for (const a of db.paymentAllocations) {
      expect(chargeIds.has(a.chargeId)).toBe(true);
      expect(paymentIds.has(a.paymentId)).toBe(true);
    }
    for (const a of db.chargeAdjustments)
      expect(chargeIds.has(a.chargeId)).toBe(true);
    for (const r of db.userRoles) {
      expect(userIds.has(r.userId)).toBe(true);
      if (r.scopeType === "branch")
        expect(branchIds.has(r.scopeId ?? "")).toBe(true);
      if (r.scopeType === "section")
        expect(sectionIds.has(r.scopeId ?? "")).toBe(true);
    }
    for (const l of db.auditLogs) expect(userIds.has(l.actorId)).toBe(true);
  });

  it("has one school with three branches, one in another currency", () => {
    expect(db.branches).toHaveLength(3);
    const currencies = db.branches.map(
      (b) => b.operatingCurrency ?? db.school.referenceCurrency,
    );
    expect(currencies.filter((c) => c === "SAR")).toHaveLength(2);
    expect(currencies.filter((c) => c !== "SAR")).toHaveLength(1);
  });

  it("has an archived previous year and an active current one", () => {
    const prev = db.academicYears.find((y) => y.id === sc.previousYear);
    const cur = db.academicYears.find((y) => y.id === sc.currentYear);
    expect(prev?.archivedAt).not.toBeNull();
    expect(prev?.isCurrent).toBe(false);
    expect(cur?.isCurrent).toBe(true);
    expect(db.academicYears.filter((y) => y.isCurrent)).toHaveLength(1);
  });

  it("has about 120 students", () => {
    expect(db.students.length).toBeGreaterThanOrEqual(115);
    expect(db.students.length).toBeLessThanOrEqual(130);
  });

  it("never has two active enrollments for a student in one year", () => {
    const seen = new Set<string>();
    for (const e of db.enrollments.filter((x) => x.status === "active")) {
      const key = `${e.studentId}:${e.academicYearId}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });

  it("has a guardian with three children", () => {
    const kids = db.studentGuardians.filter(
      (g) => g.guardianId === sc.guardianWithThreeChildren,
    );
    expect(kids).toHaveLength(3);
  });

  it("has the payer docs/usability-test.md names, in Riyadh", () => {
    const g = db.guardians.find((x) => x.id === sc.guardianWithThreeChildren);
    expect(g?.fullName).toBe("خالد عبدالعزيز الدوسري");
    expect(db.users.some((u) => u.fullName === "سارة عبد الرحيم")).toBe(true);
  });

  it("keeps payment states as stored values; «مدفوع» is only the label", () => {
    expect(S.PaymentStatus.options).toEqual([
      "draft",
      "approved",
      "cancelled",
      "refunded",
    ]);
    expect(db.payments.some((p) => p.status === "approved")).toBe(true);
  });

  it("has a withdrawn student whose remaining stays family debt (keep_full)", () => {
    const st = db.students.find((s) => s.id === sc.withdrawnStudent);
    expect(st?.status).toBe("withdrawn");
    const enr = db.enrollments.find(
      (e) =>
        e.studentId === sc.withdrawnStudent &&
        e.academicYearId === sc.currentYear,
    );
    expect(enr?.status).toBe("withdrawn");
    expect(chargesOf(sc.withdrawnStudent).length).toBeGreaterThan(0);
  });

  it("has a student transferred between two branches, old charges kept", () => {
    const enr = db.enrollments.filter(
      (e) =>
        e.studentId === sc.transferredStudent &&
        e.academicYearId === sc.currentYear,
    );
    expect(enr.map((e) => e.status).sort()).toEqual(["active", "transferred"]);
    expect(new Set(enr.map((e) => e.branchId)).size).toBe(2);
    const old = enr.find((e) => e.status === "transferred");
    expect(
      chargesOf(sc.transferredStudent).some(
        (c) => c.enrollmentId === old?.id && c.lifecycle === "active",
      ),
    ).toBe(true);
  });

  it("has families of one to four children", () => {
    const sizes = new Set(
      db.familyAccounts.map((f) => childrenOfFamily(db, f).length),
    );
    for (const n of [1, 2, 3, 4]) expect(sizes.has(n)).toBe(true);
  });

  it("has schedules of 1, 2, 4 and 5 payments, and families with none", () => {
    const lines = new Set(db.paymentSchedules.map((x) => x.lines.length));
    for (const n of [1, 2, 4, 5]) expect(lines.has(n)).toBe(true);
    expect(summaryOf(sc.families.noSchedule)[0]?.hasSchedule).toBe(false);
  });

  it("has an overdue family and a fully paid one", () => {
    expect(summaryOf(sc.families.overdue)[0]?.overdueMinor).toBeGreaterThan(0);
    const paid = summaryOf(sc.families.paid);
    expect(paid.length).toBeGreaterThan(0);
    expect(paid.every((x) => x.remainingMinor === 0)).toBe(true);
  });

  it("has an opening balance, sibling and staff discounts", () => {
    expect(
      db.charges.some(
        (c) =>
          c.kind === "opening_balance" &&
          c.familyAccountId === sc.families.openingBalance,
      ),
    ).toBe(true);
    expect(db.chargeAdjustments.some((a) => a.kind === "sibling")).toBe(true);
    const { charges, adj } = accountOf(sc.staffChildStudent);
    const ids = new Set(charges.map((c) => c.id));
    expect(
      adj.some((a) => ids.has(a.chargeId) && a.kind === "staff_child"),
    ).toBe(true);
  });

  it("has a scholarship student", () => {
    const { adj } = accountOf(sc.scholarshipStudent);
    expect(adj.some((a) => a.kind === "scholarship" && a.amountMinor < 0)).toBe(
      true,
    );
  });

  it("has a family partly paid and a fully paid student", () => {
    const partial = accountOf(sc.partialPaymentStudent);
    const left = summaryOf(partial.family.id)[0];
    expect(left?.paidMinor).toBeGreaterThan(0);
    expect(left?.remainingMinor).toBeGreaterThan(0);
    const { charges, adj, alloc } = accountOf(sc.fullyPaidStudent);
    expect(charges.every((c) => balanceOfCharge(c, adj, alloc) === 0)).toBe(
      true,
    );
  });

  it("has a cancelled receipt with reversals and a kept number", () => {
    const p = db.payments.find((x) => x.id === sc.cancelledPayment);
    expect(p?.status).toBe("cancelled");
    expect(p?.number).toMatch(/^RCPT-/);
    const allocs = db.paymentAllocations.filter(
      (a) => a.paymentId === sc.cancelledPayment,
    );
    expect(allocs.reduce((s, a) => s + a.amountMinor, 0)).toBe(0);
    expect(allocs.some((a) => a.reversesAllocationId !== null)).toBe(true);
    const moves = db.cashMovements.filter(
      (m) => m.sourceId === sc.cancelledPayment,
    );
    expect(moves.map((m) => m.kind).sort()).toEqual([
      "payment",
      "payment_reversal",
    ]);
  });

  it("has a draft receipt without a number", () => {
    const p = db.payments.find((x) => x.id === sc.draftPayment);
    expect(p?.status).toBe("draft");
    expect(p?.number).toBeNull();
  });

  it("numbers approved receipts per (branch, school year) without gaps (DEC-039)", () => {
    for (const b of db.branches) {
      const byYear = new Map<string, number[]>();
      for (const p of db.payments) {
        if (p.branchId !== b.id || p.number === null) continue;
        const [, code, year, seq] = p.number.split("-");
        expect(code).toBe(b.code);
        expect(year).toMatch(/^\d{4}$/);
        const key = year ?? "";
        byYear.set(key, [...(byYear.get(key) ?? []), Number(seq)]);
      }
      for (const nums of byYear.values()) {
        nums.sort((x, y) => x - y);
        expect(nums).toEqual(nums.map((_, i) => i + 1));
      }
    }
  });

  it("stores the USD branch receipts with a rate snapshot to SAR", () => {
    const usd = db.payments.filter((p) => p.currency === "USD");
    expect(usd.length).toBeGreaterThan(0);
    for (const p of usd) expect(p.exchangeRate?.rate).toBe("3.75");
  });

  it("never sums currencies in one family summary; a multi-currency family has one schedule per currency", () => {
    for (const f of db.familyAccounts) {
      const sums = familySummaries(db, f.id, SEED_TODAY);
      expect(new Set(sums.map((x) => x.currency)).size).toBe(sums.length);
    }
    const multi = db.familyAccounts.find(
      (f) =>
        new Set(
          db.charges
            .filter(
              (c) =>
                c.familyAccountId === f.id &&
                c.academicYearId === sc.currentYear,
            )
            .map((c) => c.currency),
        ).size > 1,
    );
    expect(multi).toBeDefined();
    const schedules = db.paymentSchedules.filter(
      (x) => x.familyAccountId === multi?.id,
    );
    expect(new Set(schedules.map((x) => x.currency)).size).toBe(
      schedules.length,
    );
  });

  it("has the five demo users", () => {
    for (const id of Object.values(users))
      expect(db.users.some((u) => u.id === id)).toBe(true);
  });
});
