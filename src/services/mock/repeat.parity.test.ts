/**
 * The form's key (02-api §6) on every money and lifecycle change: the same
 * key with the same input is done once and gives the first answer back; with
 * another input it is refused; a refused change leaves the key usable.
 * Runs on the mock and on the real server.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Charge, Enrollment, FamilyAccount, Id, StudentGuardian } from "@/shared/schemas";
import type { MockDb } from "@/mocks/types";
import { AppError } from "@/shared/errors";
import { genderPlacementProblem } from "@/shared/placement";
import { SEED_TODAY } from "@/mocks/seed";
import { parityTargets, type Parity } from "@/test/parity";

/** Everything these changes may write. */
const TABLES: (keyof MockDb)[] = [
  "charges",
  "chargeAdjustments",
  "paymentSchedules",
  "discountSuggestionDismissals",
  "enrollments",
  "studentGuardians",
  "familyAccounts",
  "auditLogs",
];

describe.each(parityTargets)("a change sent twice (%s)", (_kind, make) => {
  let h: Parity;
  beforeEach(async () => {
    h = await make();
    await h.as("owner");
  });
  afterEach(() => h.close());

  const finance = () => h.services.finance;
  const year = () => h.seed.scenarios.currentYear;
  const families = () => h.seed.scenarios.families;
  const student = () => h.seed.scenarios.overdueStudent;

  const counts = async () =>
    Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, (await h.probe.rows(t)).length] as const)));
  const codeOf = async (p: Promise<unknown>) => {
    const e = await p.then(
      () => null,
      (x: unknown) => x,
    );
    expect(e).toBeInstanceOf(AppError);
    return (e as AppError).code;
  };

  /** Runs `send` twice with one key, then `other` with the same key. */
  const once = async (send: (key: Id) => Promise<unknown>, other: ((key: Id) => Promise<unknown>) | null) => {
    const key = crypto.randomUUID();
    const before = await counts();
    const first = await send(key);
    const after = await counts();
    expect(after.auditLogs).toBeGreaterThan(before.auditLogs ?? 0);
    expect(await send(key)).toEqual(first);
    expect(await counts()).toEqual(after);
    if (other) {
      expect(await codeOf(other(key))).toBe("conflict");
      expect(await counts()).toEqual(after);
    }
  };

  const familyCharge = async (familyAccountId: Id) => {
    const [c] = await h.probe.rows<Charge>("charges", {
      familyAccountId,
      academicYearId: year(),
      lifecycle: "active",
    });
    if (!c) throw new Error("no charge");
    return c;
  };
  const discount = (chargeId: Id, amountMinor: number) => ({
    chargeId,
    kind: "manual" as const,
    inputMode: "amount" as const,
    amountMinor,
    percent: null,
    presetId: null,
    reason: "خصم استثنائي",
  });

  it("a discount", async () => {
    const c = await familyCharge(families().noSchedule);
    await once(
      (key) => finance().addDiscount(discount(c.id, 1000), key),
      (key) => finance().addDiscount(discount(c.id, 2000), key),
    );
  });

  it("a refused discount leaves its key free for the corrected one", async () => {
    const c = await familyCharge(families().noSchedule);
    const key = crypto.randomUUID();
    await codeOf(finance().addDiscount(discount(c.id, c.amountMinor * 10), key));
    const saved = await finance().addDiscount(discount(c.id, 1000), key);
    expect(saved.amountMinor).toBe(-1000);
  });

  it("the key belongs to one user and one kind of change, and must be a uuid", async () => {
    const c = await familyCharge(families().noSchedule);
    const key = crypto.randomUUID();
    await finance().addDiscount(discount(c.id, 1000), key);
    expect(await codeOf(finance().cancelCharge(c.id, { reason: "أُضيفت بالخطأ" }, key))).toBe("conflict");
    // Another user's own change under the same key is their own.
    await h.as("accountant");
    const n = (await h.probe.rows("chargeAdjustments")).length;
    await finance().addDiscount(discount(c.id, 1000), key);
    expect(await h.probe.rows("chargeAdjustments")).toHaveLength(n + 1);
    expect(await codeOf(finance().addDiscount(discount(c.id, 1000), "again"))).toBe("validation");
  });

  it("cancelling a charge", async () => {
    // Nothing is paid on this family's only year: the cancellation is allowed.
    await finance().addOpeningBalance(
      {
        familyAccountId: families().noSchedule,
        branchId: (await familyCharge(families().noSchedule)).branchId,
        amountMinor: 5000,
        description: "رصيد سابق",
      },
      crypto.randomUUID(),
    );
    const c = (await h.probe.rows<Charge>("charges", { kind: "opening_balance" })).at(-1);
    if (!c) throw new Error("no opening balance");
    await once(
      (key) => finance().cancelCharge(c.id, { reason: "أُضيفت بالخطأ" }, key),
      (key) => finance().cancelCharge(c.id, { reason: "سبب آخر" }, key),
    );
  });

  it("an opening balance", async () => {
    const familyAccountId = families().noSchedule;
    const { branchId } = await familyCharge(familyAccountId);
    const input = (amountMinor: number) => ({ familyAccountId, branchId, amountMinor, description: "رصيد سابق" });
    await once(
      (key) => finance().addOpeningBalance(input(5000), key),
      (key) => finance().addOpeningBalance(input(6000), key),
    );
  });

  it("the payment dates", async () => {
    const familyAccountId = families().noSchedule;
    const [s] = (await finance().getFamily(familyAccountId, year())).summaries;
    if (!s) throw new Error("no summary");
    const input = (amountMinor: number) => ({
      familyAccountId,
      academicYearId: year(),
      currency: s.currency,
      lines: [{ dueDate: "2026-09-01", amountMinor, label: "الدفعة 1" }],
    });
    await once(
      (key) => finance().saveSchedule(input(s.netMinor), key),
      (key) => finance().saveSchedule(input(s.netMinor - 100), key),
    );
  });

  it("the fees step", async () => {
    const draft = await finance().getStudentFeesDraft(student(), year());
    const kept = draft.items.filter((i) => i.currentMinor !== null);
    const input = (raise: number) => ({
      studentId: student(),
      enrollmentId: draft.enrollmentId ?? "",
      items: kept.map((i, n) => ({
        feeItemId: i.feeItemId,
        amountMinor: (i.currentMinor ?? 0) + (n === 0 ? raise : 0),
      })),
      discounts: [],
      schedule: "keep" as const,
      scheduleLines: null,
    });
    await once(
      (key) => finance().setStudentFees(input(1000), key),
      (key) => finance().setStudentFees(input(2000), key),
    );
  });

  it("the payer change", async () => {
    const guardians = await h.probe.rows<StudentGuardian>("studentGuardians");
    const accounts = await h.probe.rows<FamilyAccount>("familyAccounts");
    const charges = await h.probe.rows<Charge>("charges", { academicYearId: year(), lifecycle: "active" });
    const link = guardians.find((l) => {
      const payer = guardians.find((p) => p.studentId === l.studentId && p.isPayer);
      const account = accounts.find((a) => a.guardianId === payer?.guardianId);
      return !l.isPayer && charges.some((c) => c.studentId === l.studentId && c.familyAccountId === account?.id);
    });
    if (!link) throw new Error("no second guardian");
    const input = (reason: string) => ({ guardianId: link.guardianId, reason });
    await once(
      (key) => finance().changePayer(link.studentId, input("انفصال الوالدين"), key),
      (key) => finance().changePayer(link.studentId, input("سبب آخر"), key),
    );
  });

  it("the price list", async () => {
    const rows = await finance().previewPriceListApply({ branchId: null, academicYearId: year() });
    const target = rows.find((r) => r.items.length > 0 && r.blockedReason === null);
    if (!target) throw new Error("no student without fees");
    const input = { academicYearId: year(), studentIds: [target.studentId] };
    await once(
      (key) => finance().applyPriceList(input, key),
      (key) => finance().applyPriceList({ ...input, studentIds: [student()] }, key),
    );
  });

  it("a logged reminder", async () => {
    await once(
      (key) => finance().recordReminder(families().noSchedule, key),
      (key) => finance().recordReminder(families().threeKids, key),
    );
  });

  /* ---------- the student's life in the school ---------- */

  const openOf = async (studentId: Id) => {
    const e = (await h.probe.rows<Enrollment>("enrollments", { studentId })).find(
      (x) => x.academicYearId === year() && x.status === "active",
    );
    if (!e) throw new Error("no enrollment");
    return e;
  };
  const otherSection = async () => {
    const e = await openOf(student());
    const who = h.seed.db.students.find((s) => s.id === student());
    const branch = h.seed.db.branches.find((b) => b.id === e.branchId);
    const s = h.seed.db.sections.find(
      (x) =>
        x.branchId === e.branchId &&
        x.academicYearId === year() &&
        x.archivedAt === null &&
        x.id !== e.sectionId &&
        who !== undefined &&
        branch !== undefined &&
        genderPlacementProblem(who.gender, x, branch.genderPolicy) === null,
    );
    if (!s) throw new Error("no other section");
    return s.id;
  };
  const leaving = { date: SEED_TODAY, reasonCode: "relocation" as const, reasonText: "" };

  it("a transfer", async () => {
    const toSectionId = await otherSection();
    const input = (reason: string) => ({ toSectionId, date: SEED_TODAY, reason });
    await once(
      (key) => h.services.enrollments.transfer(student(), year(), input("طلب ولي الأمر"), key),
      (key) => h.services.enrollments.transfer(student(), year(), input("سبب آخر"), key),
    );
  });

  it("a withdrawal, then its waiver by the accountant", async () => {
    await h.arrange.financePolicy({ withdrawalPolicy: "waive_unpaid" });
    const { id } = await openOf(student());
    await h.as("branchManager");
    await once(
      (key) => h.services.enrollments.withdraw(student(), year(), leaving, key),
      (key) =>
        h.services.enrollments.withdraw(student(), year(), { ...leaving, reasonCode: "other", reasonText: "سبب آخر" }, key),
    );
    await h.as("accountant");
    await once((key) => finance().applyWithdrawalWaiver(id, key), null);
  });

  it("a re-enrollment", async () => {
    const sectionId = await otherSection();
    await h.services.enrollments.withdraw(student(), year(), { ...leaving, date: "2026-12-01" }, crypto.randomUUID());
    const input = (reason: string) => ({ sectionId, startDate: SEED_TODAY, reason });
    await once(
      (key) => h.services.enrollments.reenroll(student(), input("عودة الأسرة"), key),
      (key) => h.services.enrollments.reenroll(student(), input("سبب آخر"), key),
    );
  });
});
