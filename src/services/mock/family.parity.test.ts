/**
 * The family account (DEC-024..028): discounts, cancelling, payment dates,
 * opening balances, the payer change, the price list and the collection list.
 * Runs on the mock and on the real server. The tests that receive or cancel a
 * receipt run on the mock only until the server does ([http after B3]).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CashMovement, Charge, ChargeAdjustment, Id, PaymentAllocation, Student, StudentGuardian } from "@/shared/schemas";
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
  paymentAmountMinor,
  paymentRefundedMinor,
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
  /** Cancelling a receipt comes with the second half of B3-1. */
  const afterCancel = (name: string, fn: () => Promise<void>) =>
    (kind === "mock" ? it : it.skip)(`${name} [http after cancelling]`, fn);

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

  /* ---------- helpers of the tests with paid money ---------- */

  const chargeOf = async (id: Id): Promise<Charge> => {
    const [c] = await h.probe.rows<Charge>("charges", { id });
    if (!c) throw new Error("no charge");
    return c;
  };
  const allocationRows = () => h.probe.rows<PaymentAllocation>("paymentAllocations");
  const allocationsOf = (paymentId: Id) => h.probe.rows<PaymentAllocation>("paymentAllocations", { paymentId });
  /** Rows written since `before` was read. */
  const newSince = async (before: PaymentAllocation[]) => {
    const known = new Set(before.map((a) => a.id));
    return (await allocationRows()).filter((a) => !known.has(a.id));
  };
  /** Money on a charge, reversals included (a draft holds no rows). */
  const paidOn = async (chargeId: Id) =>
    (await h.probe.rows<PaymentAllocation>("paymentAllocations", { chargeId })).reduce((s, a) => s + a.amountMinor, 0);
  const netOf = async (c: Charge) =>
    c.amountMinor +
    (await h.probe.rows<ChargeAdjustment>("chargeAdjustments", { chargeId: c.id })).reduce((s, a) => s + a.amountMinor, 0);
  /** A cashbox of the branch and currency the family is charged in. */
  const boxFor = async (familyId: Id) => {
    const c = await firstCharge(familyId);
    const box = db().cashboxes.find((b) => b.branchId === c.branchId && b.currency === c.currency);
    if (!box) throw new Error("no cashbox");
    return { box, currency: c.currency, branchId: c.branchId };
  };
  const payment = async (familyId: Id, amountMinor: number, approve = true) => {
    const { box, currency } = await boxFor(familyId);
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
  /** What the ledger says is in the drawer. */
  const cashBalance = async (cashboxId: Id) =>
    (await h.probe.rows<CashMovement>("cashMovements", { cashboxId, method: "cash" })).reduce(
      (s, m) => s + (m.direction === "in" ? m.amountMinor : -m.amountMinor),
      0,
    );
  /** A covered charge in a family whose siblings still owe at least `room`. */
  const coveredChargeWithRoom = async (familyId: Id, room: number) => {
    if ((await summaryOf(familyId)).remainingMinor < room) throw new Error("no room in the family");
    for (const x of await yearChargesOf(familyId))
      if (x.studentId !== null && (await paidOn(x.id)) >= room) return x;
    throw new Error("no covered charge with room");
  };

  describe("seed", () => {
    it("every charge satisfies the no-credit invariant", async () => {
      for (const c of db().charges) {
        const { adjustments, allocations } = ledgerOf(db(), c.familyAccountId);
        expect(() => balanceOfCharge(c, adjustments, allocations)).not.toThrow();
      }
    });

    it("has the finance scenarios", async () => {
      await as("accountant");
      const must = (id: Id) => db().familyAccounts.find((x) => x.id === id)!;
      expect(childrenOfFamily(db(), must(fam().threeKids))).toHaveLength(3);
      expect(childrenOfFamily(db(), must(fam().fourKids))).toHaveLength(4);
      expect((await summaryOf(fam().overdue)).overdueMinor).toBeGreaterThan(0);
      expect((await summaryOf(fam().paid)).remainingMinor).toBe(0);
      expect((await summaryOf(fam().noSchedule)).hasSchedule).toBe(false);
      expect(
        db().charges.some((c) => c.familyAccountId === fam().openingBalance && c.kind === "opening_balance"),
      ).toBe(true);
    });
  });

  describe("what was paid", () => {
    it("every family shows the reference's figures: required, paid, left, late, credit and last payment", async () => {
      // On a copy of the seed as it was loaded, the shared reference functions.
      const reference = structuredClone(db());
      await as("accountant");
      const { items } = await svc().finance.listFamilies({ branchId: null, academicYearId: year(), pageSize: 200 });
      expect(items.length).toBeGreaterThan(20);
      expect(items.some((x) => x.summaries.some((s) => s.paidMinor > 0))).toBe(true);
      for (const x of items) {
        expect(x.summaries, x.guardianName).toEqual(familySummaries(reference, x.familyAccountId, SEED_TODAY, year()));
        const last = reference.payments
          .filter((p) => p.familyAccountId === x.familyAccountId && p.status === "approved")
          .map((p) => p.receivedOn).sort().at(-1) ?? null;
        expect(x.lastPaymentOn).toBe(last);
      }
    });

    it("the family page lists its receipts with their lines, allocations, amount and refunds, and logs them", async () => {
      await as("accountant");
      const ids = [...new Set(db().payments.filter((p) => p.status !== "approved" || db().paymentRefunds.some((r) => r.paymentId === p.id)).map((p) => p.familyAccountId))];
      expect(ids.length).toBeGreaterThan(1);
      for (const id of [...ids, fam().threeKids]) {
        const page = await svc().finance.getFamily(id, year());
        const own = db().payments.filter((p) => p.familyAccountId === id);
        expect(page.payments.map((p) => p.payment.id).sort()).toEqual(own.map((p) => p.id).sort());
        for (const x of page.payments) {
          const p = own.find((o) => o.id === x.payment.id)!;
          expect(x.payment).toMatchObject({ number: p.number, status: p.status, receivedOn: p.receivedOn, receipt: p.receipt, cancelReason: p.cancelReason });
          const lines = db().paymentLines.filter((l) => l.paymentId === p.id);
          expect(new Set(x.lines)).toEqual(new Set(lines));
          // The time is the same instant, written with another offset.
          const timed = (rows: PaymentAllocation[]) => new Set(rows.map((a) => ({ ...a, createdAt: Date.parse(a.createdAt) })));
          expect(timed(x.allocations)).toEqual(timed(db().paymentAllocations.filter((a) => a.paymentId === p.id)));
          expect(x.amountMinor).toBe(paymentAmountMinor(db(), p.id));
          expect(x.refundedMinor).toBe(paymentRefundedMinor(db(), p.id));
        }
        for (const p of own.filter((o) => o.status !== "draft"))
          expect(page.log.some((l) => l.kind === "payment" && l.reference === p.number)).toBe(true);
      }
    });
  });

  describe("family payments", () => {
    it("is idempotent on idempotencyKey", async () => {
      await as("accountant");
      const input = await payment(fam().threeKids, 10000);
      const before = (await h.probe.rows("payments")).length;
      const a = await svc().finance.createPayment(input);
      const b = await svc().finance.createPayment(input);
      expect(b.id).toBe(a.id);
      expect(b.number).toBe(a.number);
      expect(await h.probe.rows("payments")).toHaveLength(before + 1);
    });

    it("numbers and allocates only on approval; a draft holds no allocation", async () => {
      await as("accountant");
      const { branchId } = await boxFor(fam().threeKids);
      const year = receiptYearOf(db().academicYears, SEED_TODAY);
      const seq = db().paymentSequences[counterKey(branchId, year?.id ?? "")] ?? 0;
      const draft = await svc().finance.createPayment(
        await payment(fam().threeKids, 1000, false),
      );
      expect(draft.number).toBeNull();
      expect(await allocationsOf(draft.id)).toHaveLength(0);
      await svc().finance.createPayment(await payment(fam().threeKids, 1000, false));
      const approved = await svc().finance.approvePayment(draft.id, crypto.randomUUID());
      expect(approved.number).toMatch(
        new RegExp(`${String(seq + 1).padStart(6, "0")}$`),
      );
      expect(
        (await allocationsOf(draft.id)).reduce((s, a) => s + a.amountMinor, 0),
      ).toBe(1000);
    });

    it("allocates the opening balance first, then the oldest charges", async () => {
      await as("accountant");
      const family = fam().threeKids;
      const { branchId } = await boxFor(family);
      const opening = await svc().finance.addOpeningBalance({
        familyAccountId: family,
        branchId,
        amountMinor: 30000,
        description: "رصيد سابق من النظام القديم",
      }, crypto.randomUUID());
      const p = await svc().finance.createPayment(await payment(family, 20000));
      const rows = await allocationsOf(p.id);
      expect(rows).toEqual([
        expect.objectContaining({ chargeId: opening.id, amountMinor: 20000 }),
      ]);
    });

    afterCancel("cancelling restores the family and cashbox balances without deleting rows", async () => {
      await as("accountant");
      const family = fam().threeKids;
      const { box } = await boxFor(family);
      const before = await svc().finance.getFamily(family, year());
      const cashBefore = await cashBalance(box.id);
      const p = await svc().finance.createPayment(await payment(family, 25000));
      const paid = await svc().finance.getFamily(family, year());
      expect(paid.summaries[0]?.paidMinor).toBe(
        (before.summaries[0]?.paidMinor ?? 0) + 25000,
      );
      expect(await cashBalance(box.id)).toBe(cashBefore + 25000);

      const rows = await allocationsOf(p.id);
      await svc().finance.cancelPayment(p.id, { reason: "إدخال خاطئ" }, crypto.randomUUID());

      const after = await svc().finance.getFamily(family, year());
      expect(after.summaries).toEqual(before.summaries);
      expect(after.children.map((c) => c.shares)).toEqual(
        before.children.map((c) => c.shares),
      );
      expect(await cashBalance(box.id)).toBe(cashBefore);
      const allocs = await allocationsOf(p.id);
      expect(allocs).toHaveLength(rows.length * 2);
      for (const r of rows) expect(allocs).toContainEqual(r);
      expect((await h.probe.rows<{ cancelReason: string }>("payments", { id: p.id }))[0]?.cancelReason).toBe(
        "إدخال خاطئ",
      );
    });

    it("rejects paying more than the family owes", async () => {
      await as("accountant");
      const err = await rejection(
        svc().finance.createPayment(await payment(fam().paid, 100)),
      );
      expect(err.code).toBe("validation");
      expect(err.message).toBe(PAYMENT_EXCEEDS_BALANCE);
    });

    it("branch manager cannot record payments", async () => {
      await as("branchManager");
      await expectCode(
        svc().finance.createPayment(await payment(fam().threeKids, 100)),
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
  it("refuses a discount that leaves the family's paid above its net", async () => {
    await as("accountant");
    const c = await firstCharge(fam().paid);
    const err = await rejection(svc().finance.addDiscount(discount(c.id, 100), crypto.randomUUID()));
    expect(err.code).toBe("validation");
    expect(err.message).toBe(ADJUSTMENT_EXCEEDS_FAMILY_PAID);
  });

  it("moves what a discounted covered charge holds to the siblings: reversals, new rows, one audit", async () => {
    await as("accountant");
    const family = fam().threeKids;
    const c = await coveredChargeWithRoom(family, 500);
    const familyPaid = (await summaryOf(family)).paidMinor;
    const rows = await allocationRows();
    const reallocated = async () => (await audits()).filter((a) => a.action === "finance.reallocate");
    const audited = (await reallocated()).length;

    await svc().finance.addDiscount(discount(c.id, 500), crypto.randomUUID());

    // Nothing edited or deleted.
    const now = await allocationRows();
    for (const a of rows) expect(now).toContainEqual(a);
    expect(await paidOn(c.id)).toBeLessThanOrEqual(await netOf(c));
    expect((await summaryOf(family)).paidMinor).toBe(familyPaid);
    const added = await newSince(rows);
    const reversals = added.filter((a) => a.reversesAllocationId !== null);
    expect(reversals.length).toBeGreaterThan(0);
    expect(added.reduce((s, a) => s + a.amountMinor, 0)).toBe(0);
    const reallocations = await reallocated();
    expect(reallocations).toHaveLength(audited + 1);
    expect(reallocations.at(-1)?.reason).toBe(REALLOCATION_REASON);
  });

  it("re-allocation is deterministic: the same change twice gives the same rows", async () => {
    const run = async () => {
      await as("accountant");
      const c = await coveredChargeWithRoom(fam().threeKids, 500);
      const rows = await allocationRows();
      await svc().finance.addDiscount(discount(c.id, 500), crypto.randomUUID());
      return (await newSince(rows))
        .map((a) => [a.paymentId, a.chargeId, a.amountMinor, a.reversesAllocationId].join("|"))
        .sort();
    };
    const first = await run();
    await h.close();
    await reset();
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
    it("moves its paid money to the siblings' charges", async () => {
      await as("accountant");
      const family = fam().threeKids;
      const c = await coveredChargeWithRoom(family, 1);
      const held = await paidOn(c.id);
      if ((await summaryOf(family)).remainingMinor < held) throw new Error("not enough room in the family");
      const familyPaid = (await summaryOf(family)).paidMinor;
      const cancelled = await svc().finance.cancelCharge(c.id, {
        reason: "بند أضيف بالخطأ",
      }, crypto.randomUUID());
      expect(cancelled.lifecycle).toBe("cancelled");
      expect(await paidOn(c.id)).toBe(0);
      expect((await summaryOf(family)).paidMinor).toBe(familyPaid);
      expect((await audits()).slice(-2).map((a) => a.action).sort()).toEqual(["charge.cancel", "finance.reallocate"]);
    });

    it("refuses when the family's paid would exceed its net", async () => {
      await as("accountant");
      const c = await firstCharge(fam().paid);
      const err = await rejection(
        svc().finance.cancelCharge(c.id, { reason: "إلغاء تجريبي" }, crypto.randomUUID()),
      );
      expect(err.code).toBe("conflict");
      expect(err.message).toBe(CANCEL_EXCEEDS_FAMILY_PAID);
      expect((await chargeOf(c.id)).lifecycle).toBe("active");
    });
  });

  describe("family credit (refundPolicy = family_credit)", () => {
    it("keeps the excess as credit and consumes it on a new charge with explicit allocations", async () => {
      await h.arrange.financePolicy({ refundPolicy: "family_credit" });
      await as("accountant");
      const family = fam().paid;
      const c = await firstCharge(family);
      await svc().finance.addDiscount({
        chargeId: c.id,
        kind: "manual",
        inputMode: "amount",
        amountMinor: 1000,
        percent: null,
        presetId: null,
        reason: "خصم بعد السداد",
      }, crypto.randomUUID());
      expect((await summaryOf(family)).creditMinor).toBe(1000);

      const { branchId } = await boxFor(family);
      const rows = await allocationRows();
      const opening = await svc().finance.addOpeningBalance({
        familyAccountId: family,
        branchId,
        amountMinor: 600,
        description: "رسوم سابقة غير مسجلة",
      }, crypto.randomUUID());
      expect(await paidOn(opening.id)).toBe(600);
      expect((await summaryOf(family)).creditMinor).toBe(400);
      expect(
        (await newSince(rows)).every((a) => a.chargeId === opening.id && a.amountMinor > 0),
      ).toBe(true);
      const audit = (await audits()).find(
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
