import { describe, expect, it } from "vitest";
import type { z } from "zod";
import * as S from "@/shared/schemas";
import {
  balanceOfCharge,
  deriveChargeStatus,
  studentAccountSummary,
} from "@/shared/finance";
import { buildSeed, SEED_TODAY } from "./seed";
import type { MockDb } from "./types";
import { effectiveAllocations } from "./ops/queries";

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
  feePlans: S.FeePlan,
  feePlanInstallments: S.FeePlanInstallment,
  studentCharges: S.StudentCharge,
  chargeAdjustments: S.ChargeAdjustment,
  payments: S.Payment,
  paymentLines: S.PaymentLine,
  paymentAllocations: S.PaymentAllocation,
  cashboxes: S.Cashbox,
  cashMovements: S.CashMovement,
  expenseCategories: S.ExpenseCategory,
  expenses: S.Expense,
  cashClosings: S.CashClosing,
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
  db.studentCharges.filter((c) => c.studentId === studentId);
const accountOf = (studentId: string) => {
  const charges = chargesOf(studentId);
  const cids = new Set(charges.map((c) => c.id));
  const adj = db.chargeAdjustments.filter((a) => cids.has(a.chargeId));
  const alloc = effectiveAllocations(db).filter((a) => cids.has(a.chargeId));
  return { charges, adj, alloc };
};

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
    const chargeIds = ids(db.studentCharges);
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
    expect(db.students.length).toBeLessThanOrEqual(125);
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

  it("has a withdrawn student with cancelled future charges", () => {
    const st = db.students.find((s) => s.id === sc.withdrawnStudent);
    expect(st?.status).toBe("withdrawn");
    const enr = db.enrollments.find(
      (e) =>
        e.studentId === sc.withdrawnStudent &&
        e.academicYearId === sc.currentYear,
    );
    expect(enr?.status).toBe("withdrawn");
    expect(
      chargesOf(sc.withdrawnStudent).some((c) => c.lifecycle === "cancelled"),
    ).toBe(true);
  });

  it("has a student transferred between two branches", () => {
    const enr = db.enrollments.filter(
      (e) =>
        e.studentId === sc.transferredStudent &&
        e.academicYearId === sc.currentYear,
    );
    expect(enr.map((e) => e.status).sort()).toEqual(["active", "transferred"]);
    expect(new Set(enr.map((e) => e.branchId)).size).toBe(2);
  });

  it("has a student with overdue charges and a late fee", () => {
    const { charges, adj, alloc } = accountOf(sc.overdueStudent);
    const statuses = charges.map((c) =>
      deriveChargeStatus(c, adj, alloc, SEED_TODAY),
    );
    expect(statuses).toContain("overdue");
    expect(adj.some((a) => a.kind === "late_fee")).toBe(true);
  });

  it("has a scholarship student", () => {
    const { adj } = accountOf(sc.scholarshipStudent);
    expect(adj.some((a) => a.kind === "scholarship" && a.amountMinor < 0)).toBe(
      true,
    );
  });

  it("has a partial payment", () => {
    const { charges, adj, alloc } = accountOf(sc.partialPaymentStudent);
    expect(
      charges.map((c) => deriveChargeStatus(c, adj, alloc, SEED_TODAY)),
    ).toContain("partial");
  });

  it("has a fully paid student", () => {
    const { charges, adj, alloc } = accountOf(sc.fullyPaidStudent);
    expect(
      charges.every((c) => balanceOfCharge(c, adj, alloc).amountMinor === 0),
    ).toBe(true);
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

  it("numbers approved receipts per branch without gaps", () => {
    for (const b of db.branches) {
      const nums = db.payments
        .filter((p) => p.branchId === b.id && p.number !== null)
        .map((p) => Number(p.number?.split("-")[2]))
        .sort((x, y) => x - y);
      expect(nums).toEqual(nums.map((_, i) => i + 1));
    }
  });

  it("stores the USD branch receipts with a rate snapshot to SAR", () => {
    const usd = db.payments.filter((p) => p.currency === "USD");
    expect(usd.length).toBeGreaterThan(0);
    for (const p of usd) expect(p.exchangeRate?.rate).toBe("3.75");
  });

  it("never sums currencies in one student summary", () => {
    for (const s of db.students) {
      const { charges, adj, alloc } = accountOf(s.id);
      const sums = studentAccountSummary(charges, adj, alloc, SEED_TODAY);
      expect(new Set(sums.map((x) => x.currency)).size).toBe(sums.length);
    }
  });

  it("has the five demo users", () => {
    for (const id of Object.values(users))
      expect(db.users.some((u) => u.id === id)).toBe(true);
  });
});
