/**
 * The family account (DEC-024..028): discounts, cancelling, payment dates,
 * opening balances, the payer change, the price list and the collection list.
 * Runs on the mock and on the real server. The rules that need paid money run
 * on the mock only until payments exist on the server ([http after B3]).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Charge, ChargeAdjustment, Id, Student, StudentGuardian } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import {
  ADJUSTMENT_EXCEEDS_FAMILY_PAID,
  CANCEL_EXCEEDS_FAMILY_PAID,
  PAYMENT_EXCEEDS_BALANCE,
  balanceOfCharge,
  percentOf,
} from "@/shared/finance";
import {
  CREDIT_REASON,
  REALLOCATION_REASON,
  childrenOfFamily,
  familySummaries,
  ledgerOf,
} from "@/mocks/ops/family";
import { counterKey, receiptYearOf } from "@/shared/receiptNumber";
import { SEED_TODAY } from "@/mocks/seed";
import { splitFullName } from "@/shared/names";
import { parityTargets, type Parity } from "@/test/parity";

type AuditRow = { action: string; reason: string | null };

describe.each(parityTargets)("family account (%s)", (kind, make) => {
  let h: Parity;
  const svc = () => h.services;
  const seed = () => h.seed;
  const afterB3 = (name: string, fn: () => Promise<void>) =>
    (kind === "mock" ? it : it.skip)(`${name} [http after B3]`, fn);

  const reset = async () => {
    h = await make();
    await h.as("owner");
  };
  beforeEach(reset);
  afterEach(() => h.close());

  const as = (who: Parameters<Parity["as"]>[0]) => h.as(who);
  const year = () => seed().scenarios.currentYear;
  const fam = () => seed().scenarios.families;
  /** The mock's live rows; only the mock-only tests read them. */
  const db = () => seed().db;

  const rejection = async (p: Promise<unknown>) => {
    const err: unknown = await p.then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(AppError);
    return err as AppError;
  };
  const expectCode = async (p: Promise<unknown>, code: AppError["code"]) =>
    expect((await rejection(p)).code).toBe(code);

  const yearChargesOf = (familyId: Id) =>
    h.probe.rows<Charge>("charges", { familyAccountId: familyId, academicYearId: year(), lifecycle: "active" });
  const firstCharge = async (familyId: Id) => {
    const c = (await yearChargesOf(familyId))[0];
    if (!c) throw new Error("no charge");
    return c;
  };
  const summaryOf = async (familyId: Id) => {
    const s = (await svc().finance.getFamily(familyId, year())).summaries[0];
    if (!s) throw new Error("no summary");
    return s;
  };
  const adjustmentCount = async () => (await h.probe.rows("chargeAdjustments")).length;
  const audits = () => h.probe.rows<AuditRow>("auditLogs");
  const lastAction = async () => (await audits()).at(-1)?.action;
  const payerLinksOf = async (familyId: Id) => {
    const [family] = await h.probe.rows<{ guardianId: Id }>("familyAccounts", { id: familyId });
    return h.probe.rows<StudentGuardian>("studentGuardians", { guardianId: family?.guardianId, isPayer: true });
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

  /* ---------- helpers of the mock-only tests (paid money) ---------- */

  const chargeOf = (id: Id): Charge => {
    const c = db().charges.find((x) => x.id === id);
    if (!c) throw new Error("no charge");
    return c;
  };
  const yearCharges = (familyId: Id) =>
    db().charges.filter(
      (c) => c.familyAccountId === familyId && c.academicYearId === year() && c.lifecycle === "active",
    );
  /** Live (approved, not reversed) money on a charge. */
  const paidOn = (chargeId: Id) =>
    ledgerOf(db(), chargeOf(chargeId).familyAccountId)
      .allocations.filter((a) => a.chargeId === chargeId)
      .reduce((s, a) => s + a.amountMinor, 0);
  const netOf = (c: Charge) =>
    c.amountMinor +
    db().chargeAdjustments.filter((a) => a.chargeId === c.id).reduce((s, a) => s + a.amountMinor, 0);
  const summary = (familyId: Id) => {
    const s = familySummaries(db(), familyId, SEED_TODAY, year())[0];
    if (!s) throw new Error("no summary");
    return s;
  };
  /** A cashbox of the branch and currency the family is charged in. */
  const boxFor = (familyId: Id) => {
    const c = yearCharges(familyId)[0];
    const box = db().cashboxes.find((b) => b.branchId === c?.branchId && b.currency === c.currency);
    if (!c || !box) throw new Error("no cashbox");
    return { box, currency: c.currency, branchId: c.branchId };
  };
  const payment = (familyId: Id, amountMinor: number, approve = true) => {
    const { box, currency } = boxFor(familyId);
    return {
      idempotencyKey: crypto.randomUUID(),
      familyAccountId: familyId,
      cashboxId: box.id,
      currency,
      receivedOn: SEED_TODAY,
      notes: null,
      lines: [{ method: "cash" as const, currency, amountMinor, reference: null }],
      approve,
    };
  };
  const cashBalance = async (cashboxId: Id) =>
    (await svc().cash.listCashboxes({ branchId: null })).find((c) => c.id === cashboxId)?.balance.amountMinor;
  /** A covered charge in a family whose siblings still owe at least `room`. */
  const coveredChargeWithRoom = (familyId: Id, room: number) => {
    const c = yearCharges(familyId).find((x) => x.studentId !== null && paidOn(x.id) >= room);
    if (!c || summary(familyId).remainingMinor < room) throw new Error("no covered charge with room");
    return c;
  };

  describe("seed", () => {
    it("every charge satisfies the no-credit invariant", async () => {
      for (const c of db().charges) {
        const { adjustments, allocations } = ledgerOf(db(), c.familyAccountId);
        expect(() => balanceOfCharge(c, adjustments, allocations)).not.toThrow();
      }
    });

    afterB3("has the finance scenarios", async () => {
      const must = (id: Id) => db().familyAccounts.find((x) => x.id === id)!;
      expect(childrenOfFamily(db(), must(fam().threeKids))).toHaveLength(3);
      expect(childrenOfFamily(db(), must(fam().fourKids))).toHaveLength(4);
      expect(summary(fam().overdue).overdueMinor).toBeGreaterThan(0);
      expect(summary(fam().paid).remainingMinor).toBe(0);
      expect(summary(fam().noSchedule).hasSchedule).toBe(false);
      expect(
        db().charges.some((c) => c.familyAccountId === fam().openingBalance && c.kind === "opening_balance"),
      ).toBe(true);
    });
  });

  describe("family payments", () => {
    afterB3("is idempotent on idempotencyKey", async () => {
      await as("accountant");
      const input = payment(fam().threeKids, 10000);
      const before = db().payments.length;
      const a = await svc().finance.createPayment(input);
      const b = await svc().finance.createPayment(input);
      expect(b.id).toBe(a.id);
      expect(b.number).toBe(a.number);
      expect(db().payments.length).toBe(before + 1);
    });

    afterB3("numbers and allocates only on approval; a draft holds no allocation", async () => {
      await as("accountant");
      const { branchId } = boxFor(fam().threeKids);
      const year = receiptYearOf(db().academicYears, SEED_TODAY);
      const seq = db().paymentSequences[counterKey(branchId, year?.id ?? "")] ?? 0;
      const draft = await svc().finance.createPayment(
        payment(fam().threeKids, 1000, false),
      );
      expect(draft.number).toBeNull();
      expect(db().paymentAllocations.some((a) => a.paymentId === draft.id)).toBe(
        false,
      );
      await svc().finance.createPayment(payment(fam().threeKids, 1000, false));
      const approved = await svc().finance.approvePayment(draft.id, crypto.randomUUID());
      expect(approved.number).toMatch(
        new RegExp(`${String(seq + 1).padStart(6, "0")}$`),
      );
      expect(
        db().paymentAllocations
          .filter((a) => a.paymentId === draft.id)
          .reduce((s, a) => s + a.amountMinor, 0),
      ).toBe(1000);
    });

    afterB3("allocates the opening balance first, then the oldest charges", async () => {
      await as("accountant");
      const family = fam().threeKids;
      const { branchId } = boxFor(family);
      const opening = await svc().finance.addOpeningBalance({
        familyAccountId: family,
        branchId,
        amountMinor: 30000,
        description: "رصيد سابق من النظام القديم",
      }, crypto.randomUUID());
      const p = await svc().finance.createPayment(payment(family, 20000));
      const rows = db().paymentAllocations.filter((a) => a.paymentId === p.id);
      expect(rows).toEqual([
        expect.objectContaining({ chargeId: opening.id, amountMinor: 20000 }),
      ]);
    });

    afterB3("cancelling restores the family and cashbox balances without deleting rows", async () => {
      await as("accountant");
      const family = fam().threeKids;
      const { box } = boxFor(family);
      const before = await svc().finance.getFamily(family, year());
      const cashBefore = await cashBalance(box.id);
      const p = await svc().finance.createPayment(payment(family, 25000));
      const paid = await svc().finance.getFamily(family, year());
      expect(paid.summaries[0]?.paidMinor).toBe(
        (before.summaries[0]?.paidMinor ?? 0) + 25000,
      );
      expect(await cashBalance(box.id)).toBe((cashBefore ?? 0) + 25000);

      const rows = db().paymentAllocations.filter((a) => a.paymentId === p.id);
      await svc().finance.cancelPayment(p.id, { reason: "إدخال خاطئ" }, crypto.randomUUID());

      const after = await svc().finance.getFamily(family, year());
      expect(after.summaries).toEqual(before.summaries);
      expect(after.children.map((c) => c.shares)).toEqual(
        before.children.map((c) => c.shares),
      );
      expect(await cashBalance(box.id)).toBe(cashBefore);
      const allocs = db().paymentAllocations.filter((a) => a.paymentId === p.id);
      expect(allocs).toHaveLength(rows.length * 2);
      for (const r of rows) expect(allocs).toContainEqual(r);
      expect(db().payments.find((x) => x.id === p.id)?.cancelReason).toBe(
        "إدخال خاطئ",
      );
    });

    afterB3("rejects paying more than the family owes", async () => {
      await as("accountant");
      const err = await rejection(
        svc().finance.createPayment(payment(fam().paid, 100)),
      );
      expect(err.code).toBe("validation");
      expect(err.message).toBe(PAYMENT_EXCEEDS_BALANCE);
    });

    afterB3("branch manager cannot record payments", async () => {
      await as("branchManager");
      await expectCode(
        svc().finance.createPayment(payment(fam().threeKids, 100)),
        "forbidden",
      );
    });
  });

  describe("discounts", () => {
    it("a discount lowers the family remaining and is audited", async () => {
      await as("accountant");
      const family = fam().threeKids;
      const c = await firstCharge(family);
      const before = (await summaryOf(family)).remainingMinor;
      await svc().finance.addDiscount(discount(c.id, 100), crypto.randomUUID());
      expect((await summaryOf(family)).remainingMinor).toBe(before - 100);
      expect(await lastAction()).toBe("charge.adjust");
    });

    it("a percent discount rounds half-up on the charge amount", async () => {
      await as("accountant");
      const c = await firstCharge(fam().threeKids);
      const row = await svc().finance.addDiscount({
        ...discount(c.id, 0),
        inputMode: "percent",
        amountMinor: null,
        percent: 12.5,
      }, crypto.randomUUID());
      expect(row.amountMinor).toBe(-percentOf(c.amountMinor, 12.5));
      expect(row.percent).toBe(12.5);
    });

    it("a user outside discountGrantRoles cannot grant a discount, even through the service", async () => {
      const { policy } = await svc().financeSettings.get();
      await svc().financeSettings.updatePolicy({ ...policy, discountGrantRoles: ["owner"] });
      await as("accountant");
      const family = fam().threeKids;
      const c = await firstCharge(family);
      const before = await adjustmentCount();
      await expectCode(svc().finance.addDiscount(discount(c.id, 100), crypto.randomUUID()), "forbidden");
      expect(await adjustmentCount()).toBe(before);
      expect((await svc().finance.getFamily(family, year())).can.grantDiscount).toBe(false);

      const student = c.studentId;
      const enrollmentId = c.enrollmentId;
      if (!student || !enrollmentId) throw new Error("no student charge");
      await expectCode(
        svc().finance.setStudentFees({
          studentId: student,
          enrollmentId,
          items: (await yearChargesOf(family))
            .filter((x) => x.studentId === student && x.feeItemId !== null)
            .map((x) => ({ feeItemId: x.feeItemId ?? "", amountMinor: x.amountMinor })),
          discounts: [
            {
              feeItemId: c.feeItemId ?? "",
              kind: "manual",
              inputMode: "amount",
              amountMinor: 100,
              percent: null,
              presetId: null,
              reason: "خصم من نموذج الرسوم",
            },
          ],
          schedule: "keep",
          scheduleLines: null,
        }, crypto.randomUUID()),
        "forbidden",
      );
      expect(await adjustmentCount()).toBe(before);

      await as("owner");
      await svc().finance.addDiscount(discount(c.id, 100), crypto.randomUUID());
      expect(await adjustmentCount()).toBe(before + 1);
    });

    it("refuses a discount bigger than the charge's net", async () => {
      await as("accountant");
      const c = await firstCharge(fam().threeKids);
      const before = await adjustmentCount();
      await expectCode(svc().finance.addDiscount(discount(c.id, c.amountMinor + 1), crypto.randomUUID()), "validation");
      expect(await adjustmentCount()).toBe(before);
    });
  afterB3("refuses a discount that leaves the family's paid above its net", async () => {
    await as("accountant");
    const c = yearCharges(fam().paid)[0];
    if (!c) throw new Error("no charge");
    const err = await rejection(svc().finance.addDiscount(discount(c.id, 100), crypto.randomUUID()));
    expect(err.code).toBe("validation");
    expect(err.message).toBe(ADJUSTMENT_EXCEEDS_FAMILY_PAID);
  });

  afterB3("moves what a discounted covered charge holds to the siblings: reversals, new rows, one audit", async () => {
    await as("accountant");
    const family = fam().threeKids;
    const c = coveredChargeWithRoom(family, 500);
    const original = db().paymentAllocations.filter((a) => a.chargeId === c.id);
    const familyPaid = summary(family).paidMinor;
    const rows = db().paymentAllocations.length;
    const audits = db().auditLogs.length;

    await svc().finance.addDiscount(discount(c.id, 500), crypto.randomUUID());

    // Nothing edited or deleted.
    for (const a of original) expect(db().paymentAllocations).toContainEqual(a);
    expect(paidOn(c.id)).toBeLessThanOrEqual(netOf(c));
    expect(summary(family).paidMinor).toBe(familyPaid);
    const added = db().paymentAllocations.slice(rows);
    const reversals = added.filter((a) => a.reversesAllocationId !== null);
    expect(reversals.length).toBeGreaterThan(0);
    expect(added.reduce((s, a) => s + a.amountMinor, 0)).toBe(0);
    const reallocations = db().auditLogs
      .slice(audits)
      .filter((a) => a.action === "finance.reallocate");
    expect(reallocations).toHaveLength(1);
    expect(reallocations[0]?.reason).toBe(REALLOCATION_REASON);
  });

  afterB3("re-allocation is deterministic: the same change twice gives the same rows", async () => {
    const run = async () => {
      reset();
      await as("accountant");
      const c = coveredChargeWithRoom(fam().threeKids, 500);
      const rows = db().paymentAllocations.length;
      await svc().finance.addDiscount(discount(c.id, 500), crypto.randomUUID());
      const ids = new Map(db().paymentAllocations.map((a, i) => [a.id, i]));
      return db().paymentAllocations.slice(rows).map((a) => ({
        paymentId: a.paymentId,
        chargeId: a.chargeId,
        amountMinor: a.amountMinor,
        reverses:
          a.reversesAllocationId === null
            ? null
            : ids.get(a.reversesAllocationId),
      }));
    };
    const first = await run();
    const second = await run();
    expect(first.length).toBeGreaterThan(0);
    expect(second).toEqual(first);
  });


    it("branch manager cannot discount or cancel charges", async () => {
      const c = await firstCharge(fam().threeKids);
      await as("branchManager");
      await expectCode(svc().finance.addDiscount(discount(c.id, 100), crypto.randomUUID()), "forbidden");
      await expectCode(svc().finance.cancelCharge(c.id, { reason: "إلغاء" }, crypto.randomUUID()), "forbidden");
    });
  });

  describe("cancelling a charge (nothing paid)", () => {
    it("lowers the remaining, keeps the row, is audited, and never twice", async () => {
      await as("accountant");
      const family = fam().noSchedule;
      const c = await firstCharge(family);
      const net = (await summaryOf(family)).netMinor;
      const unpaid = (await svc().finance.getFamily(family, year())).children
        .flatMap((x) => x.charges)
        .find((v) => v.paidMinor === 0);
      const target = unpaid?.charge ?? c;
      const targetNet = (await svc().finance.getFamily(family, year())).children
        .flatMap((x) => x.charges)
        .find((v) => v.charge.id === target.id)?.netMinor;
      const cancelled = await svc().finance.cancelCharge(target.id, { reason: "بند أضيف بالخطأ" }, crypto.randomUUID());
      expect(cancelled.lifecycle).toBe("cancelled");
      expect(cancelled.cancelReason).toBe("بند أضيف بالخطأ");
      expect((await summaryOf(family)).netMinor).toBe(net - (targetNet ?? 0));
      expect(await lastAction()).toBe("charge.cancel");
      expect(await h.probe.rows("charges", { id: target.id })).toHaveLength(1);
      await expectCode(svc().finance.cancelCharge(target.id, { reason: "مرة ثانية" }, crypto.randomUUID()), "conflict");
    });
  });

  describe("cancelling a charge", () => {
    afterB3("moves its paid money to the siblings' charges", async () => {
      await as("accountant");
      const family = fam().threeKids;
      const c = coveredChargeWithRoom(family, 1);
      const held = paidOn(c.id);
      if (summary(family).remainingMinor - 0 < held)
        throw new Error("not enough room in the family");
      const familyPaid = summary(family).paidMinor;
      const cancelled = await svc().finance.cancelCharge(c.id, {
        reason: "بند أضيف بالخطأ",
      }, crypto.randomUUID());
      expect(cancelled.lifecycle).toBe("cancelled");
      expect(paidOn(c.id)).toBe(0);
      expect(summary(family).paidMinor).toBe(familyPaid);
      const actions = db().auditLogs.slice(-2).map((a) => a.action);
      expect(actions).toEqual(["finance.reallocate", "charge.cancel"]);
    });

    afterB3("refuses when the family's paid would exceed its net", async () => {
      await as("accountant");
      const c = yearCharges(fam().paid)[0];
      if (!c) throw new Error("no charge");
      const err = await rejection(
        svc().finance.cancelCharge(c.id, { reason: "إلغاء تجريبي" }, crypto.randomUUID()),
      );
      expect(err.code).toBe("conflict");
      expect(err.message).toBe(CANCEL_EXCEEDS_FAMILY_PAID);
      expect(chargeOf(c.id).lifecycle).toBe("active");
    });
  });

  describe("family credit (refundPolicy = family_credit)", () => {
    afterB3("keeps the excess as credit and consumes it on a new charge with explicit allocations", async () => {
      await h.arrange.financePolicy({ refundPolicy: "family_credit" });
      await as("accountant");
      const family = fam().paid;
      const c = yearCharges(family)[0];
      if (!c) throw new Error("no charge");
      await svc().finance.addDiscount({
        chargeId: c.id,
        kind: "manual",
        inputMode: "amount",
        amountMinor: 1000,
        percent: null,
        presetId: null,
        reason: "خصم بعد السداد",
      }, crypto.randomUUID());
      expect(summary(family).creditMinor).toBe(1000);

      const { branchId } = boxFor(family);
      const rows = db().paymentAllocations.length;
      const opening = await svc().finance.addOpeningBalance({
        familyAccountId: family,
        branchId,
        amountMinor: 600,
        description: "رسوم سابقة غير مسجلة",
      }, crypto.randomUUID());
      expect(paidOn(opening.id)).toBe(600);
      expect(summary(family).creditMinor).toBe(400);
      expect(
        db().paymentAllocations
          .slice(rows)
          .every((a) => a.chargeId === opening.id && a.amountMinor > 0),
      ).toBe(true);
      const audit = db().auditLogs.find(
        (a) => a.action === "finance.credit_applied",
      );
      expect(audit?.reason).toBe(CREDIT_REASON);
    });
  });

  describe("opening balance", () => {
    const add = async (family: Id) =>
      svc().finance.addOpeningBalance({
        familyAccountId: family,
        branchId: (await firstCharge(family)).branchId,
        amountMinor: 5000,
        description: "رصيد سابق",
      }, crypto.randomUUID());

    it("is added to the family and audited", async () => {
      await as("accountant");
      const family = fam().threeKids;
      const net = (await summaryOf(family)).netMinor;
      const charge = await add(family);
      expect(charge).toMatchObject({ kind: "opening_balance", studentId: null, amountMinor: 5000 });
      expect((await summaryOf(family)).netMinor).toBe(net + 5000);
      const detail = await svc().finance.getFamily(family, year());
      expect(detail.openingBalances.map((v) => v.charge.id)).toContain(charge.id);
      expect(await lastAction()).toBe("family.opening_balance");
    });

    it("is refused when the policy does not allow it", async () => {
      await h.arrange.financePolicy({ allowOpeningBalance: false });
      await as("accountant");
      const family = fam().threeKids;
      const before = (await h.probe.rows("charges")).length;
      await expectCode(add(family), "forbidden");
      expect(await h.probe.rows("charges")).toHaveLength(before);
    });
  });

  describe("schedule", () => {
    it("refuses lines above the year's net and computes overdue cumulatively", async () => {
      await as("accountant");
      const family = fam().noSchedule;
      const s = await summaryOf(family);
      const base = { familyAccountId: family, academicYearId: year(), currency: s.currency };
      const line = (amountMinor: number) => ({ dueDate: "2026-09-01", amountMinor, label: "الدفعة 1" });
      await expectCode(svc().finance.saveSchedule({ ...base, lines: [line(s.netMinor + 1)] }, crypto.randomUUID()), "validation");
      const saved = await svc().finance.saveSchedule({ ...base, lines: [line(s.netMinor)] }, crypto.randomUUID());
      expect(saved.lines).toEqual([line(s.netMinor)]);
      const after = await summaryOf(family);
      expect(after.hasSchedule).toBe(true);
      expect(after.overdueMinor).toBe(Math.max(0, s.netMinor - s.paidMinor));
      expect(await lastAction()).toBe("family.schedule");
      // The late family shows in the month's collection with what is late.
      const month = await svc().finance.monthCollection({ branchId: null, academicYearId: year() });
      expect(month.rows.find((r) => r.familyAccountId === family)).toMatchObject({
        late: true,
        askMinor: after.overdueMinor,
        lastReminderAt: null,
      });
      const { at } = await svc().finance.recordReminder(family, crypto.randomUUID());
      expect((await audits()).filter((a) => a.action === "family.remind")).toHaveLength(1);
      const again = await svc().finance.monthCollection({ branchId: null, academicYearId: year() });
      expect(again.rows.find((r) => r.familyAccountId === family)?.lastReminderAt).toBe(at);
    });
  });

  describe("payer change", () => {
    /** A student with unpaid charges and a second, non-payer guardian. */
    const candidate = async () => {
      for (const link of seed().db.studentGuardians.filter((l) => !l.isPayer)) {
        const account = await svc().finance.getStudentAccount(link.studentId, year());
        const own = account.charges.filter(
          (v) => v.charge.familyAccountId === account.familyAccountId && v.remainingMinor > 0,
        );
        if (own.length > 0 && account.familyAccountId)
          return { link, oldFamily: account.familyAccountId, moving: own.reduce((s, v) => s + v.remainingMinor, 0) };
      }
      throw new Error("no candidate");
    };
    const movedOf = async (guardianId: Id, studentId: Id) => {
      const [family] = await h.probe.rows<{ id: Id }>("familyAccounts", { guardianId });
      return h.probe.rows<Charge>("charges", { familyAccountId: family?.id, studentId, academicYearId: year() });
    };

    it("setPayer refuses while there are unpaid charges", async () => {
      const { link } = await candidate();
      await expectCode(svc().students.setPayer(link.studentId, link.guardianId), "conflict");
    });

    it("changePayer moves the unpaid part to the new family with a reason and audit", async () => {
      const { link, oldFamily, moving } = await candidate();
      const oldRemaining = (await summaryOf(oldFamily)).remainingMinor;

      await svc().finance.changePayer(link.studentId, { guardianId: link.guardianId, reason: "انفصال الوالدين" }, crypto.randomUUID());

      const audit = (await audits()).at(-1);
      expect(audit?.action).toBe("student.payer_change");
      expect(audit?.reason).toBe("انفصال الوالدين");
      expect((await summaryOf(oldFamily)).remainingMinor).toBe(oldRemaining - moving);
      const moved = await movedOf(link.guardianId, link.studentId);
      expect(moved.reduce((s, c) => s + c.amountMinor, 0)).toBe(moving);
      expect(moved.every((c) => c.description.endsWith("(منقول)"))).toBe(true);
      const [payer] = await h.probe.rows<StudentGuardian>("studentGuardians", { studentId: link.studentId, isPayer: true });
      expect(payer?.guardianId).toBe(link.guardianId);
    });

    it("can change back: the figures return and the fees step edits the current payer's copy", async () => {
      const { link, oldFamily } = await candidate();
      const [first] = await h.probe.rows<StudentGuardian>("studentGuardians", { studentId: link.studentId, isPayer: true });
      const before = await summaryOf(oldFamily);
      await svc().finance.changePayer(link.studentId, { guardianId: link.guardianId, reason: "انفصال الوالدين" }, crypto.randomUUID());
      await svc().finance.changePayer(link.studentId, { guardianId: first!.guardianId, reason: "عاد الأب للسداد" }, crypto.randomUUID());
      expect((await summaryOf(oldFamily)).remainingMinor).toBe(before.remainingMinor);

      const draft = await svc().finance.getStudentFeesDraft(link.studentId, year());
      expect(draft.familyAccountId).toBe(oldFamily);
      const own = await h.probe.rows<Charge>("charges", {
        studentId: link.studentId,
        academicYearId: year(),
        familyAccountId: oldFamily,
        lifecycle: "active",
      });
      for (const item of draft.items.filter((i) => i.currentMinor !== null)) {
        const newest = own.filter((c) => c.feeItemId === item.feeItemId).at(-1);
        expect(item.currentMinor).toBe(newest?.amountMinor);
      }
      // Saving the step as it was opened changes nothing for either payer.
      await svc().finance.setStudentFees({
        studentId: link.studentId,
        enrollmentId: draft.enrollmentId ?? "",
        items: draft.items
          .filter((i) => i.currentMinor !== null)
          .map((i) => ({ feeItemId: i.feeItemId, amountMinor: i.currentMinor ?? 0 })),
        discounts: [],
        schedule: "keep",
        scheduleLines: null,
      }, crypto.randomUUID());
      expect((await summaryOf(oldFamily)).remainingMinor).toBe(before.remainingMinor);
      const moved = await movedOf(link.guardianId, link.studentId);
      const balances = (await svc().finance.getStudentAccount(link.studentId, year())).charges;
      for (const c of moved) expect(balances.find((v) => v.charge.id === c.id)?.remainingMinor ?? 0).toBe(0);
    });
  });

  describe("price list", () => {
    it("applies the price list to students with no fees, after a preview", async () => {
      await as("accountant");
      const rows = await svc().finance.previewPriceListApply({ branchId: null, academicYearId: year() });
      const target = rows.find((r) => r.items.length > 0 && r.blockedReason === null);
      if (!target) throw new Error("no student without fees in the seed");
      const charges = (await h.probe.rows<Charge>("charges")).length;
      const before = (await audits()).length;
      const res = await svc().finance.applyPriceList({ academicYearId: year(), studentIds: [target.studentId] }, crypto.randomUUID());
      expect(res.applied).toBe(1);
      const added = (await h.probe.rows<Charge>("charges")).slice(charges);
      expect(added.every((c) => c.studentId === target.studentId)).toBe(true);
      expect(added.reduce((s, c) => s + c.amountMinor, 0)).toBe(target.items.reduce((s, i) => s + i.amountMinor, 0));
      expect((await audits()).slice(before).filter((a) => a.action === "price_list.apply")).toHaveLength(1);
      const again = await svc().finance.previewPriceListApply({ branchId: null, academicYearId: year() });
      expect(again.some((r) => r.studentId === target.studentId)).toBe(false);
    });
  });

  describe("fees draft", () => {
    it("suggests the sibling discount for a younger child, none for the eldest", async () => {
      const links = await payerLinksOf(fam().threeKids);
      const drafts = [];
      for (const l of links) drafts.push(await svc().finance.getStudentFeesDraft(l.studentId, year()));
      const eldest = drafts.find((d) => d.siblingOrder === 1);
      const third = drafts.find((d) => d.siblingOrder === 3);
      expect(eldest?.suggestedPresetIds).toEqual([]);
      const preset = seed().db.discountPresets.find((p) => p.id === third?.suggestedPresetIds[0]);
      expect(preset?.siblingOrderAtLeast).toBe(3);
    });
  });

  describe("sibling order policy and discount alerts (DEC-027)", () => {
    /** A new child of the family, enrolled today in a sibling's section. */
    const addChild = async (familyId: Id, birthDate: string) => {
      const [link] = await payerLinksOf(familyId);
      const [st] = await h.probe.rows<Student>("students", { id: link?.studentId });
      const [enr] = await h.probe.rows<{ sectionId: Id }>("enrollments", {
        studentId: link?.studentId,
        academicYearId: year(),
        status: "active",
      });
      if (!link || !st || !enr) throw new Error("seed: no sibling to copy");
      const res = await svc().students.registerFamily({
        idempotencyKey: crypto.randomUUID(),
        guardian: { mode: "existing", guardianId: link.guardianId },
        relation: link.relation,
        children: [
          {
            student: {
              ...splitFullName("وليد المضاف حديثاً الأخ"),
              gender: st.gender,
              birthDate,
              phone: null,
              photoAttachmentId: null,
              notes: null,
            },
            placement: { academicYearId: year(), sectionId: enr.sectionId, startDate: SEED_TODAY },
          },
        ],
        fees: null,
      });
      return res.students[0]!.id;
    };
    /** Gives the new child its tuition (no discount) through the service. */
    const chargeTuition = async (studentId: Id) => {
      const draft = await svc().finance.getStudentFeesDraft(studentId, year());
      const tuition = draft.items.find((i) => i.kind === "tuition");
      if (!tuition) throw new Error("no tuition item");
      await svc().finance.setStudentFees({
        studentId,
        enrollmentId: draft.enrollmentId ?? "",
        items: [{ feeItemId: tuition.feeItemId, amountMinor: 1000000 }],
        discounts: [],
        schedule: "keep",
        scheduleLines: null,
      }, crypto.randomUUID());
    };
    /** A child of the three with no sibling discount, made the eldest of them. */
    const eldestWithoutDiscount = async () => {
      const presetCharges = new Set(
        (await h.probe.rows<ChargeAdjustment>("chargeAdjustments")).filter((a) => a.presetId !== null).map((a) => a.chargeId),
      );
      const charges = await h.probe.rows<Charge>("charges");
      const first = (await payerLinksOf(fam().threeKids))
        .map((l) => l.studentId)
        .find((sid) => !charges.some((c) => c.studentId === sid && presetCharges.has(c.id)));
      if (!first) throw new Error("seed: no child without a sibling discount");
      await svc().students.update(first, { birthDate: "2009-01-01" });
      return first;
    };

    it("the seed families have no alert under the default (enrollment) order", async () => {
      expect((await svc().financeSettings.get()).policy.siblingOrderBy).toBe("enrollment");
      const detail = await svc().finance.getFamily(fam().threeKids, year());
      expect(detail.discountAlerts).toEqual([]);
    });

    it("enrollment order: the child enrolled fourth is the fourth, even the eldest", async () => {
      const eldest = await addChild(fam().threeKids, "2008-01-01");
      const draft = await svc().finance.getStudentFeesDraft(eldest, year());
      expect(draft.siblingOrder).toBe(4);
      expect(draft.siblingOrderBy).toBe("enrollment");
      expect(draft.suggestedPresetIds).toHaveLength(1);
      expect(draft.otherAlerts).toEqual([]);
    });

    it("age order: an elder child enrolled fourth shows the alert on a younger one; dismissing it does not repeat", async () => {
      await h.arrange.financePolicy({ siblingOrderBy: "age" });
      const first = await eldestWithoutDiscount();
      const elder = await addChild(fam().threeKids, "2008-01-01");

      const draft = await svc().finance.getStudentFeesDraft(elder, year());
      expect(draft.siblingOrder).toBe(1);
      expect(draft.suggestedPresetIds).toEqual([]);
      expect(draft.otherAlerts.map((a) => [a.studentId, a.order])).toEqual([[first, 2]]);
      await chargeTuition(elder);

      const detail = await svc().finance.getFamily(fam().threeKids, year());
      const alert = detail.discountAlerts[0];
      expect(detail.discountAlerts).toHaveLength(1);
      expect(alert?.studentId).toBe(first);
      if (!alert) return;

      const input = {
        familyAccountId: fam().threeKids,
        academicYearId: year(),
        studentId: alert.studentId,
        presetId: alert.presetId,
      };
      const before = (await audits()).length;
      await svc().finance.dismissSuggestedDiscount(input, crypto.randomUUID());
      expect((await audits()).slice(before).filter((a) => a.action === "discount_suggestion.dismiss")).toHaveLength(1);
      expect((await svc().finance.getFamily(fam().threeKids, year())).discountAlerts).toEqual([]);
      expect((await svc().finance.getStudentFeesDraft(elder, year())).otherAlerts).toEqual([]);
      await expectCode(svc().finance.dismissSuggestedDiscount(input, crypto.randomUUID()), "conflict");
    });

    it("applies an alert's preset on the child's tuition, with the discount rights", async () => {
      await h.arrange.financePolicy({ siblingOrderBy: "age" });
      const first = await eldestWithoutDiscount();
      await chargeTuition(await addChild(fam().threeKids, "2008-01-01"));
      const [alert] = (await svc().finance.getFamily(fam().threeKids, year())).discountAlerts;
      if (!alert) throw new Error("no alert");
      const input = {
        familyAccountId: fam().threeKids,
        academicYearId: year(),
        studentId: alert.studentId,
        presetId: alert.presetId,
      };

      await as("teacher");
      await expectCode(svc().finance.applySuggestedDiscount(input, crypto.randomUUID()), "forbidden");
      await as("owner");
      const row = await svc().finance.applySuggestedDiscount(input, crypto.randomUUID());
      expect(row.presetId).toBe(alert.presetId);
      expect(row.reason).toContain("الابن الثاني بين إخوته (حسب العمر)");
      const [charge] = await h.probe.rows<Charge>("charges", { id: row.chargeId });
      expect(charge?.studentId).toBe(first);
      const [item] = await h.probe.rows<{ kind: string }>("feeItems", { id: charge?.feeItemId });
      expect(item?.kind).toBe("tuition");
      expect((await svc().finance.getFamily(fam().threeKids, year())).discountAlerts).toEqual([]);
    });
  });

  describe("collection list: search, counts, old guardian links (DEC-028)", () => {
    const list = (search: string, filter?: "overdue" | "remaining" | "paid") =>
      svc().finance.listFamilies({ branchId: null, academicYearId: year(), search, filter, page: 1, pageSize: 100 });
    const nonPayerMother = () => seed().db.studentGuardians.find((l) => l.relation === "mother" && !l.isPayer);

    it("finds the payer's family through another guardian (the mother)", async () => {
      const motherLink = nonPayerMother();
      const sdb = seed().db;
      const mother = sdb.guardians.find((g) => g.id === motherLink?.guardianId);
      const payerId = sdb.studentGuardians.find((l) => l.studentId === motherLink?.studentId && l.isPayer)?.guardianId;
      if (!mother || !payerId) throw new Error("seed: no non-payer mother");
      const res = await list(mother.fullName);
      const row = res.items.find((r) => r.guardianId === payerId);
      expect(row?.matchedVia).toBe(`الأم: ${mother.fullName}`);
      expect(row?.children.length).toBeGreaterThan(0);
    });

    it("finds a family by a child's student number", async () => {
      const [link] = await payerLinksOf(fam().threeKids);
      const [st] = await h.probe.rows<Student>("students", { id: link?.studentId });
      const res = await list(st?.studentNumber ?? "-");
      expect(res.items.map((r) => r.familyAccountId)).toContain(fam().threeKids);
    });

    it("counts each status button like the list shows it", async () => {
      const counts = await svc().finance.countFamilies({ branchId: null, academicYearId: year(), search: "" });
      expect(counts.all).toBe((await list("")).total);
      expect(counts.overdue).toBe((await list("", "overdue")).total);
      expect(counts.remaining).toBe((await list("", "remaining")).total);
      expect(counts.paid).toBe((await list("", "paid")).total);
      expect(counts.overdue).toBeGreaterThan(0);
    });

    it("a family of another branch is not found and not listed", async () => {
      const mine = seed().db.userRoles.find((r) => r.userId === seed().users.branchManager)?.scopeId;
      const inMine = new Set(
        (await h.probe.rows<{ studentId: Id; branchId: Id }>("enrollments"))
          .filter((e) => e.branchId === mine)
          .map((e) => e.studentId),
      );
      const charged = new Set(
        (await h.probe.rows<Charge>("charges")).filter((c) => c.branchId === mine).map((c) => c.familyAccountId),
      );
      const away = (await list("")).items.find(
        (f) =>
          f.children.length > 0 &&
          !charged.has(f.familyAccountId) &&
          f.children.every((c) => !inMine.has(c.id)),
      );
      if (!mine || !away) throw new Error("seed: no family outside the manager's branch");
      await as("branchManager");
      await expectCode(svc().finance.getFamily(away.familyAccountId, year()), "not_found");
      expect((await list("")).items.map((f) => f.familyAccountId)).not.toContain(away.familyAccountId);
    });

    it("leads a guardian to the payer's account", async () => {
      const [family] = await h.probe.rows<{ guardianId: Id }>("familyAccounts", { id: fam().threeKids });
      expect(await svc().finance.familyOfGuardian(family!.guardianId)).toEqual([
        expect.objectContaining({ familyAccountId: fam().threeKids }),
      ]);
      const res = await svc().finance.familyOfGuardian(nonPayerMother()?.guardianId ?? "");
      expect(res.length).toBeGreaterThan(0);
    });
  });
});
