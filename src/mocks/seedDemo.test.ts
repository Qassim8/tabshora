import { describe, expect, it } from "vitest";
import { buildDemoSeed } from "./seedDemo";
import { monthDue } from "@/shared/monthCollection";
import { familyNetPaid } from "./ops/family";

const TODAY = "2026-12-20";

describe("the preview school (one branch)", () => {
  const seed = buildDemoSeed(TODAY);
  const { db, scenarios } = seed;

  it("has exactly one active branch, «الرئيسي», in one currency", () => {
    expect(db.branches).toHaveLength(1);
    expect(db.branches[0]?.name).toBe("الرئيسي");
    expect(db.branches[0]?.archivedAt).toBeNull();
    expect(db.cashboxes).toHaveLength(1);
    expect(
      db.charges.every((c) => c.currency === db.school.referenceCurrency),
    ).toBe(true);
    expect(
      db.students.every((s) =>
        db.enrollments.some(
          (e) => e.studentId === s.id && e.branchId === db.branches[0]?.id,
        ),
      ),
    ).toBe(true);
  });

  it("is deterministic for the same day", () => {
    const again = buildDemoSeed(TODAY);
    expect(JSON.stringify(again.db)).toBe(JSON.stringify(db));
  });

  it("has families of every size from one to five children", () => {
    const sizes = new Set(
      db.familyAccounts.map(
        (a) =>
          new Set(
            db.charges
              .filter((c) => c.familyAccountId === a.id)
              .map((c) => c.studentId),
          ).size,
      ),
    );
    for (const n of [1, 2, 3, 4, 5])
      expect(sizes.has(n), `size ${n}`).toBe(true);
  });

  it("gives the discounts a school gives: siblings, staff children, a scholarship", () => {
    const kinds = new Set(db.chargeAdjustments.map((a) => a.kind));
    expect(kinds).toEqual(
      expect.objectContaining(
        new Set(["sibling", "staff_child", "scholarship"]),
      ),
    );
    expect(db.discountPresets.map((p) => p.kind).sort()).toEqual([
      "scholarship",
      "sibling",
      "sibling",
      "staff_child",
    ]);
  });

  it("leaves one family eligible for a sibling discount that is not granted", () => {
    const account = scenarios.families.siblingEligible;
    const kids = new Set(
      db.charges
        .filter((c) => c.familyAccountId === account)
        .map((c) => c.studentId),
    );
    expect(kids.size).toBe(3);
    const granted = db.chargeAdjustments.filter(
      (a) =>
        a.kind === "sibling" &&
        db.charges.some(
          (c) => c.id === a.chargeId && c.familyAccountId === account,
        ),
    );
    expect(granted).toHaveLength(1);
  });

  it("tells the money stories: arrears, paid in full, opening balance, cancelled receipt", () => {
    const owes = (id: string) => {
      const { netMinor, paidMinor } = familyNetPaid(db, id, "SAR");
      return netMinor - paidMinor;
    };
    expect(owes(scenarios.families.paidFull)).toBe(0);
    expect(owes(scenarios.families.overdue)).toBeGreaterThan(0);
    expect(owes(scenarios.families.newUnpaid)).toBeGreaterThan(0);
    expect(
      db.charges.some(
        (c) =>
          c.familyAccountId === scenarios.families.openingBalance &&
          c.kind === "opening_balance",
      ),
    ).toBe(true);
    expect(
      db.payments.filter(
        (p) =>
          p.familyAccountId === scenarios.families.cancelledReceipt &&
          p.status === "cancelled",
      ),
    ).toHaveLength(1);
    expect(db.payments.some((p) => p.status === "approved")).toBe(true);
  });

  it("uses more than one way of paying", () => {
    const methods = new Set(db.paymentLines.map((l) => l.method));
    expect(methods.has("cash")).toBe(true);
    expect(methods.has("bank_transfer")).toBe(true);
    expect(methods.has("bankak_sdg")).toBe(true);
  });

  it("has Bankak payments in pounds, each with its own number, and the last rate saved", () => {
    const lines = db.paymentLines.filter((l) => l.method === "bankak_sdg");
    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(new Set(lines.map((l) => l.reference)).size).toBe(lines.length);
    for (const l of lines) {
      expect(l.foreign?.currency).toBe("SDG");
      expect(l.foreign?.amountMinor).toBeGreaterThan(l.amountMinor);
    }
    expect(db.school.financePolicy.lastBankakRate).toMatch(/^\d+$/);
  });

  it("has two closed cash days, in order, and the last school day still open", () => {
    const live = db.cashDayClosings.filter((c) => c.reopenedAt === null);
    expect(live.map((c) => c.date).sort()).toEqual([...scenarios.closedDays]);
    const cashDays = new Set(
      db.cashMovements
        .filter((m) => m.method === "cash")
        .map((m) => m.occurredOn),
    );
    expect(cashDays.size).toBeGreaterThanOrEqual(3);
    for (const d of cashDays) expect(d < TODAY).toBe(true);
  });

  it("has expenses by cash and by transfer", () => {
    expect(db.expenses.length).toBeGreaterThan(5);
    expect(new Set(db.expenses.map((e) => e.method))).toEqual(
      new Set(["cash", "bank_transfer"]),
    );
  });

  it("has late payers for «تحصيل الشهر», some already reminded and some never", () => {
    let late = 0;
    let thisMonth = 0;
    for (const sch of db.paymentSchedules) {
      const { netMinor, paidMinor } = familyNetPaid(
        db,
        sch.familyAccountId,
        sch.currency,
      );
      const due = monthDue(sch.lines, netMinor, paidMinor, TODAY);
      if (due.lateMinor > 0) late += 1;
      if (due.dueThisMonth) thisMonth += 1;
    }
    expect(late).toBeGreaterThanOrEqual(3);
    expect(thisMonth).toBeGreaterThanOrEqual(1);
    const reminded = new Set(
      db.auditLogs
        .filter((l) => l.action === "family.remind")
        .map((l) => l.entityId),
    );
    expect(reminded.size).toBeGreaterThanOrEqual(1);
    expect(reminded.size).toBeLessThan(late);
  });

  it("is built from the day it is opened, not a fixed date", () => {
    const later = buildDemoSeed("2027-03-09");
    expect(later.db.academicYears[0]?.name).toBe("2026–2027");
    expect(later.scenarios.closedDays[1] < "2027-03-09").toBe(true);
    const next = buildDemoSeed("2027-09-20");
    expect(next.db.academicYears[0]?.name).toBe("2027–2028");
  });

  it("uses Sudanese names", () => {
    const joined = db.students.map((s) => s.fullName).join(" ");
    expect(joined).toMatch(/الطيب|الفاتح|عثمان|بشير|حمزة|آمنة|سلمى|رحاب|مصطفى/);
  });
});
