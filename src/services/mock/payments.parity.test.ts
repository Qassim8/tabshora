/**
 * Receiving a payment (DEC-024/029/039/044) on both sides: the methods, mixed
 * totals, idempotency, the excess rule, backdating, cancelling, refunds, the
 * frozen receipt and the numbers by school year. Bankak has its own file.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CashMovement, CreatePaymentInput, Id, PaymentAllocation, PaymentLine, PaymentMethod } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { SEED_TODAY } from "@/mocks/seed";
import { addDays } from "@/shared/dates";
import { counterKey, yearCode } from "@/shared/receiptNumber";
import { parityTargets, type Parity } from "@/test/parity";

type AuditRow = { action: string; entityId: Id };
type Line = { method: PaymentMethod; amountMinor: number; reference?: string };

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

describe.each(parityTargets)("receiving payments (%s)", (_kind, make) => {
  let h: Parity;
  const svc = () => h.services;
  const as = (who: Parameters<Parity["as"]>[0]) => h.as(who);
  const year = () => h.seed.scenarios.currentYear;
  const fam = () => h.seed.scenarios.families;

  beforeEach(async () => {
    h = await make();
    await as("financeAffairs");
  });
  afterEach(() => h.close());

  const summary = async (familyId: Id) => {
    const s = (await svc().finance.getFamily(familyId, year())).summaries[0];
    if (!s) throw new Error("no summary");
    return s;
  };

  const boxFor = (familyId: Id) => {
    const db = h.seed.db;
    const c = db.charges.find(
      (x) => x.familyAccountId === familyId && x.academicYearId === year() && x.lifecycle === "active",
    );
    const box = db.cashboxes.find((b) => b.branchId === c?.branchId && b.currency === c.currency);
    if (!c || !box) throw new Error("no cashbox");
    return { box, currency: c.currency, branchId: c.branchId };
  };

  const input = (
    familyId: Id,
    lines: Line[],
    over: Partial<CreatePaymentInput> = {},
  ): CreatePaymentInput => {
    const { box, currency } = boxFor(familyId);
    return {
      idempotencyKey: crypto.randomUUID(),
      familyAccountId: familyId,
      cashboxId: box.id,
      currency,
      receivedOn: SEED_TODAY,
      notes: null,
      lines: lines.map((l) => ({
        method: l.method,
        currency,
        amountMinor: l.amountMinor,
        reference: l.reference ?? null,
      })),
      totalMinor: lines.reduce((s, l) => s + l.amountMinor, 0),
      approve: true,
      ...over,
    };
  };

  describe("receiving a payment", () => {
    it.each<[string, Line[]]>([
      ["cash", [{ method: "cash", amountMinor: 100000 }]],
      [
        "bank transfer with a reference",
        [{ method: "bank_transfer", amountMinor: 50000, reference: "TRX-77" }],
      ],
      [
        "mixed",
        [
          { method: "cash", amountMinor: 30000 },
          { method: "bank_transfer", amountMinor: 20000 },
        ],
      ],
    ])("%s: approved at once, numbered, frozen and verifiable", async (_, lines) => {
      const family = fam().threeKids;
      const before = (await summary(family)).remainingMinor;
      const p = await svc().finance.createPayment(input(family, lines));
      const total = lines.reduce((s, l) => s + l.amountMinor, 0);

      expect(p.status).toBe("approved");
      expect(p.number).toMatch(/^RCPT-[A-Z0-9]+-\d{4}-\d{6}$/);
      expect(p.verificationToken).toMatch(/^[1-9][A-Za-z0-9_-]{22}$/);
      expect(p.verificationToken).not.toContain(p.number ?? "x");
      expect((await summary(family)).remainingMinor).toBe(before - total);

      const r = p.receipt;
      if (!r) throw new Error("no receipt");
      expect(r.amountMinor).toBe(total);
      expect(r.lines.map((l) => l.method)).toEqual(lines.map((l) => l.method));
      expect(r.receivedByName).toBe(
        h.seed.db.users.find((u) => u.id === h.seed.users.financeAffairs)?.fullName,
      );
      expect(r.totals.remainingMinor).toBe(before - total);
      expect(r.children.length).toBeGreaterThan(0);
      expect(r.children.every((c) => c.gradeName !== null)).toBe(true);
      expect(r.school.name).toBe(h.seed.db.school.name);
      if (lines[0]?.reference)
        expect(r.lines[0]?.reference).toBe(lines[0].reference);
    });

    it("payroll deduction: refused without a staff child, allowed by the policy", async () => {
      const family = fam().threeKids;
      const lines: Line[] = [{ method: "payroll_deduction", amountMinor: 10000 }];
      await expectCode(
        svc().finance.createPayment(input(family, lines)),
        "validation",
      );
      await h.arrange.financePolicy({ payrollDeductionForAll: true });
      const p = await svc().finance.createPayment(input(family, lines));
      expect(p.receipt?.lines[0]?.method).toBe("payroll_deduction");
    });

    it("keeps the transfer notice attached to the line", async () => {
      const family = fam().threeKids;
      const { id } = await svc().attachments.upload({
        fileName: "notice.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,iVBORw0KGgo=",
      });
      const req = input(family, [{ method: "bank_transfer", amountMinor: 5000 }]);
      req.lines[0] = { ...req.lines[0]!, attachmentId: id };
      const p = await svc().finance.createPayment(req);
      expect((await h.probe.rows<PaymentLine>("paymentLines", { paymentId: p.id }))[0]?.attachmentId).toBe(id);
      expect((await svc().attachments.get(id)).id).toBe(id);
    });

    it("mixed lines must add up to the amount typed", async () => {
      const req = input(fam().threeKids, [
        { method: "cash", amountMinor: 30000 },
        { method: "bank_transfer", amountMinor: 20000 },
      ]);
      const err = await rejection(
        svc().finance.createPayment({ ...req, totalMinor: 60000 }),
      );
      expect(err.code).toBe("validation");
    });

    it("a double click (same key, twice at once) makes one receipt", async () => {
      const req = input(fam().threeKids, [{ method: "cash", amountMinor: 1000 }]);
      const before = (await h.probe.rows("payments")).length;
      const [a, b] = await Promise.all([
        svc().finance.createPayment(req),
        svc().finance.createPayment(req),
      ]);
      expect(a.id).toBe(b.id);
      expect(await h.probe.rows("payments")).toHaveLength(before + 1);
      expect(await h.probe.rows("cashMovements", { sourceId: a.id })).toHaveLength(1);
    });

    it("refuses more than what is left, unless the policy keeps it as credit", async () => {
      const family = fam().threeKids;
      const left = (await summary(family)).remainingMinor;
      const over: Line[] = [{ method: "cash", amountMinor: left + 5000 }];
      const err = await rejection(svc().finance.createPayment(input(family, over)));
      expect(err.message).toContain("أكبر من المتبقي");
      // Under «manual» a surplus comes from a later discount, never at the desk (DEC-044).
      await h.arrange.financePolicy({ refundPolicy: "manual" });
      await expectCode(svc().finance.createPayment(input(family, over)), "validation");

      await h.arrange.financePolicy({ refundPolicy: "family_credit" });
      const p = await svc().finance.createPayment(input(family, over));
      expect(p.receipt?.totals.creditMinor).toBe(5000);
      expect(p.receipt?.totals.remainingMinor).toBe(0);
    });

    it("an earlier date needs payments:backdate and is written down; a later one is refused", async () => {
      const family = fam().threeKids;
      const yesterday = addDays(SEED_TODAY, -1);
      const lines: Line[] = [{ method: "cash", amountMinor: 1000 }];
      await expectCode(
        svc().finance.createPayment(
          input(family, lines, { receivedOn: yesterday }),
        ),
        "forbidden",
      );
      await as("accountant");
      const p = await svc().finance.createPayment(
        input(family, lines, { receivedOn: yesterday }),
      );
      expect(p.receivedOn).toBe(yesterday);
      expect(await h.probe.rows<AuditRow>("auditLogs", { action: "payment.backdate", entityId: p.id })).toHaveLength(1);
      await expectCode(
        svc().finance.createPayment(
          input(family, lines, { receivedOn: addDays(SEED_TODAY, 1) }),
        ),
        "validation",
      );
    });
  });

  it("a receipt is approved once: again under a new key it says so and moves no money", async () => {
    const family = fam().threeKids;
    const draft = await svc().finance.createPayment(input(family, [{ method: "cash", amountMinor: 1000 }], { approve: false }));
    const p = await svc().finance.approvePayment(draft.id, crypto.randomUUID());
    const left = (await summary(family)).remainingMinor;
    const e = await rejection(svc().finance.approvePayment(draft.id, crypto.randomUUID()));
    expect(e.code).toBe("conflict");
    expect(e.message).toContain("مسودة");
    expect((await summary(family)).remainingMinor).toBe(left);
    expect((await svc().finance.getReceipt(p.id)).payment.number).toBe(p.number);
    expect(await h.probe.rows("cashMovements", { sourceId: p.id })).toHaveLength(1);
  });

  it("a closed day takes no cash; a transfer is not the drawer's", async () => {
    const family = fam().threeKids;
    const { box } = boxFor(family);
    const closed = h.seed.db.cashDayClosings.filter((c) => c.cashboxId === box.id && c.reopenedAt === null).at(-1);
    if (!closed) throw new Error("the seed has no closed day");
    await as("accountant");
    const on = (method: "cash" | "bank_transfer") =>
      svc().finance.createPayment(input(family, [{ method, amountMinor: 1000 }], { receivedOn: closed.date }));
    const e = await rejection(on("cash"));
    expect(e.code).toBe("validation");
    expect(e.message).toContain("مقفل");
    expect((await on("bank_transfer")).receivedOn).toBe(closed.date);
  });

  type Movement = Pick<CashMovement, "id" | "kind" | "direction" | "method" | "amountMinor" | "occurredOn" | "reversesMovementId">;
  const movementsOf = (id: Id) => h.probe.rows<Movement>("cashMovements", { sourceId: id });
  const allocationsOf = (paymentId: Id) => h.probe.rows<PaymentAllocation>("paymentAllocations", { paymentId });
  const auditsOf = async (entityId: Id) => (await h.probe.rows<AuditRow>("auditLogs", { entityId })).map((a) => a.action);
  const cancel = (id: Id, reason = "خطأ في المبلغ", key = crypto.randomUUID()) => svc().finance.cancelPayment(id, { reason }, key);
  const refund = (id: Id, amountMinor: number, key = crypto.randomUUID()) =>
    svc().finance.refundPayment(id, { amountMinor, reason: "انسحاب ابن" }, key);

  describe("cancelling a receipt", () => {
    it("restores the balances, keeps the number, says «ملغى» and never twice", async () => {
      const family = fam().threeKids;
      const before = await svc().finance.getFamily(family, year());
      const p = await svc().finance.createPayment(
        input(family, [{ method: "cash", amountMinor: 5000 }, { method: "card", amountMinor: 2000 }]),
      );
      const done = await cancel(p.id);
      // The receipt as printed, its number and its public link stay.
      expect(done).toMatchObject({ status: "cancelled", number: p.number, receipt: p.receipt, cancelReason: "خطأ في المبلغ", verificationToken: p.verificationToken });
      expect((await svc().publicReceipts.verify(p.verificationToken ?? "")).status).toBe("cancelled");
      expect((await svc().finance.getFamily(family, year())).summaries).toEqual(before.summaries);

      // Each cash row has its opposite, dated today; nothing was edited.
      const rows = await movementsOf(p.id);
      const back = rows.filter((m) => m.kind === "payment_reversal");
      expect(rows).toHaveLength(4);
      for (const m of rows.filter((x) => x.kind === "payment"))
        expect(back).toContainEqual(
          expect.objectContaining({ reversesMovementId: m.id, direction: "out", method: m.method, amountMinor: m.amountMinor, occurredOn: SEED_TODAY }),
        );
      expect(await auditsOf(p.id)).toContain("payment.cancel");

      const again = await rejection(cancel(p.id, "مرة ثانية"));
      expect([again.code, again.message]).toEqual(["conflict", "الإيصال ملغى من قبل"]);
      await as("owner");
      await h.arrange.financePolicy({ refundPolicy: "manual" });
      await expectCode(refund(p.id, 1000), "conflict");
      expect(await movementsOf(p.id)).toHaveLength(4);
      // The cancelled number is never given again.
      const next = await svc().finance.createPayment(input(family, [{ method: "cash", amountMinor: 1000 }]));
      expect(next.number).not.toBe(p.number);
    });

    it("the same key cancels once and gives the same answer", async () => {
      const p = await svc().finance.createPayment(input(fam().threeKids, [{ method: "cash", amountMinor: 1000 }]));
      const key = crypto.randomUUID();
      const [a, b] = await Promise.all([cancel(p.id, "إيصال مكرر", key), cancel(p.id, "إيصال مكرر", key)]);
      expect(b).toEqual(a);
      expect(await movementsOf(p.id)).toHaveLength(2);
    });

    it("a draft is cancelled without any money moving, and a reason is always needed", async () => {
      const draft = await svc().finance.createPayment(input(fam().threeKids, [{ method: "cash", amountMinor: 1000 }], { approve: false }));
      await expectCode(cancel(draft.id, "  "), "validation");
      expect(await cancel(draft.id, "لم يدفع")).toMatchObject({ status: "cancelled", number: null });
      expect(await movementsOf(draft.id)).toEqual([]);
      expect(await allocationsOf(draft.id)).toEqual([]);
      await expectCode(svc().finance.approvePayment(draft.id, crypto.randomUUID()), "conflict");
    });

    it("a closed day's receipt needs payments:cancel_closed, is written down apart, and its cash goes back today", async () => {
      const { box } = boxFor(fam().threeKids);
      const closed = h.seed.db.cashDayClosings.filter((c) => c.cashboxId === box.id && c.reopenedAt === null).at(-1);
      const old = h.seed.db.payments.find(
        (p) =>
          p.cashboxId === box.id && p.status === "approved" && p.receivedOn <= (closed?.date ?? "") &&
          h.seed.db.paymentLines.some((l) => l.paymentId === p.id && l.method === "cash"),
      );
      if (!old) throw new Error("seed: no closed day's cash receipt");
      expect((await svc().finance.getReceipt(old.id)).dayClosed).toBe(true);
      await expectCode(cancel(old.id), "forbidden");
      expect((await svc().finance.getReceipt(old.id)).payment.status).toBe("approved");
      await as("accountant");
      await cancel(old.id, "إيصال مكرر");
      const actions = await auditsOf(old.id);
      expect(actions).toContain("payment.cancel_after_closing");
      expect(actions).not.toContain("payment.cancel");
      const back = (await movementsOf(old.id)).filter((m) => m.kind === "payment_reversal");
      expect(back.length).toBeGreaterThan(0);
      expect(new Set(back.map((m) => m.occurredOn))).toEqual(new Set([SEED_TODAY]));
    });

    it("money moved by a later discount is taken back from where it is now", async () => {
      await as("accountant");
      const family = fam().threeKids;
      const before = (await summary(family)).remainingMinor;
      const p = await svc().finance.createPayment(input(family, [{ method: "cash", amountMinor: 3000 }]));
      const [first] = await allocationsOf(p.id);
      const charge = h.seed.db.charges.find((c) => c.id === first?.chargeId);
      if (!first || !charge) throw new Error("no allocation");
      // Cover the charge, then discount it: part of this receipt moves to a sibling.
      const left = (await svc().finance.getFamily(family, year())).summaries[0]?.remainingMinor ?? 0;
      const all = await svc().finance.createPayment(input(family, [{ method: "bank_transfer", amountMinor: left - 5000, reference: "T1" }]));
      await svc().finance.addDiscount(
        { chargeId: charge.id, kind: "manual", inputMode: "amount", amountMinor: 1000, percent: null, presetId: null, reason: "خصم بعد الدفع" },
        crypto.randomUUID(),
      );
      await cancel(all.id);
      await cancel(p.id);
      expect((await summary(family)).remainingMinor).toBe(before - 1000);
      for (const id of [p.id, all.id])
        expect((await allocationsOf(id)).reduce((s, a) => s + a.amountMinor, 0)).toBe(0);
    });

    it("family_credit: another receipt's unused money covers what cancelling reopened", async () => {
      const family = fam().threeKids;
      const used = async (id: Id) => (await allocationsOf(id)).reduce((sum, x) => sum + x.amountMinor, 0);
      await h.arrange.financePolicy({ refundPolicy: "family_credit" });
      const first = await svc().finance.createPayment(input(family, [{ method: "cash", amountMinor: 5000 }]));
      const rest = (await summary(family)).remainingMinor;
      const second = await svc().finance.createPayment(input(family, [{ method: "cash", amountMinor: rest + 2000 }]));
      expect(await used(second.id)).toBe(rest);
      await cancel(first.id);
      expect(await used(first.id)).toBe(0);
      expect(await used(second.id)).toBe(rest + 2000);
    });

    it("another branch's receipt is not found, and a role without the right is refused", async () => {
      const p = await svc().finance.createPayment(input(fam().threeKids, [{ method: "cash", amountMinor: 1000 }]));
      await expectCode(cancel(crypto.randomUUID()), "not_found");
      await as("branchManager");
      await expectCode(cancel(p.id), "forbidden");
      await expectCode(refund(p.id, 100), "forbidden");
    });
  });

  describe("giving money back", () => {
    it("is not offered or allowed under refundPolicy = none", async () => {
      await as("accountant");
      const family = fam().threeKids;
      const p = await svc().finance.createPayment(input(family, [{ method: "cash", amountMinor: 3000 }]));
      expect((await svc().finance.getReceipt(p.id)).can.refund).toBe(false);
      expect((await svc().finance.getFamily(family, year())).can.refundPayment).toBe(false);
      for (const refundPolicy of ["none", "family_credit"] as const) {
        await h.arrange.financePolicy({ refundPolicy });
        const e = await rejection(refund(p.id, 1000));
        expect([e.code, e.message]).toEqual(["conflict", "الاسترداد غير مفعّل في سياسات المالية"]);
      }
    });

    it("manual: part then the rest, money out of the cashbox, owed again; then no cancel", async () => {
      await h.arrange.financePolicy({ refundPolicy: "manual" });
      const family = fam().threeKids;
      const p = await svc().finance.createPayment(
        input(family, [{ method: "card", amountMinor: 1000 }, { method: "cash", amountMinor: 2000 }]),
      );
      await expectCode(refund(p.id, 1000), "forbidden");
      await as("accountant");
      const left = (await summary(family)).remainingMinor;
      const part = await refund(p.id, 1000);
      // Cash when the receipt had cash, whatever line came first.
      expect(part).toMatchObject({ paymentId: p.id, amountMinor: 1000, method: "cash", refundedOn: SEED_TODAY });
      expect((await summary(family)).remainingMinor).toBe(left + 1000);
      expect(await svc().finance.getReceipt(p.id)).toMatchObject({ heldMinor: 2000, refundedMinor: 1000, payment: { status: "approved" }, can: { cancel: false } });
      const over = await rejection(refund(p.id, 2001));
      expect(over.code).toBe("validation");
      expect(over.message).toContain("أكبر مما بقي");
      const no = await rejection(cancel(p.id));
      expect([no.code, no.message]).toEqual(["conflict", "لا يُلغى إيصال سُجّل عليه استرداد"]);
      await refund(p.id, 2000);
      expect((await svc().finance.getReceipt(p.id)).payment.status).toBe("refunded");
      expect((await summary(family)).remainingMinor).toBe(left + 3000);
      expect((await movementsOf(p.id)).filter((m) => m.kind === "refund").map((m) => [m.direction, m.method, m.amountMinor, m.occurredOn])).toEqual([
        ["out", "cash", 1000, SEED_TODAY],
        ["out", "cash", 2000, SEED_TODAY],
      ]);
      expect((await auditsOf(p.id)).filter((a) => a === "payment.refund")).toHaveLength(2);
      await expectCode(refund(p.id, 1), "conflict");
      const refunded = await rejection(cancel(p.id));
      expect([refunded.code, refunded.message]).toEqual(["conflict", "لا يُلغى إيصال مسترد"]);
    });

    it("takes the money not used on fees first, then the last fees covered", async () => {
      await h.arrange.financePolicy({ refundPolicy: "manual" });
      await as("accountant");
      const family = fam().threeKids;
      // The opening balance is covered first, so it is the last to reopen.
      const opening = await svc().finance.addOpeningBalance(
        { familyAccountId: family, branchId: boxFor(family).branchId, amountMinor: 4000, description: "رصيد سابق" },
        crypto.randomUUID(),
      );
      const p = await svc().finance.createPayment(
        input(family, [{ method: "bank_transfer", amountMinor: (await summary(family)).remainingMinor, reference: "T9" }]),
      );
      const rows = await allocationsOf(p.id);
      const fee = rows.find((a) => a.chargeId !== opening.id);
      expect(rows).toHaveLength(2);
      expect(rows.find((a) => a.chargeId === opening.id)?.amountMinor).toBe(4000);
      if (!fee) throw new Error("no fee paid");
      // Everything is paid: a discount now leaves 700 that no fee needs.
      await svc().finance.addDiscount(
        { chargeId: fee.chargeId, kind: "manual", inputMode: "amount", amountMinor: 700, percent: null, presetId: null, reason: "خصم بعد الدفع" },
        crypto.randomUUID(),
      );
      const settled = await allocationsOf(p.id);
      expect(settled).toHaveLength(3);
      expect((await refund(p.id, 700)).method).toBe("bank_transfer");
      expect(await allocationsOf(p.id)).toHaveLength(3);
      expect((await summary(family)).remainingMinor).toBe(0);
      // From here on the fees reopen, the last covered first.
      await refund(p.id, fee.amountMinor - 700 + 1);
      const seen = new Set(settled.map((a) => a.id));
      const reversed = (await allocationsOf(p.id)).filter((a) => !seen.has(a.id));
      expect(reversed).toHaveLength(2);
      expect(reversed.find((a) => a.chargeId === fee.chargeId)?.amountMinor).toBe(700 - fee.amountMinor);
      expect(reversed.find((a) => a.chargeId === opening.id)?.amountMinor).toBe(-1);
      expect((await summary(family)).remainingMinor).toBe(fee.amountMinor - 700 + 1);
    });

    it("the same key gives money back once", async () => {
      await h.arrange.financePolicy({ refundPolicy: "manual" });
      await as("accountant");
      const p = await svc().finance.createPayment(input(fam().threeKids, [{ method: "cash", amountMinor: 3000 }]));
      const key = crypto.randomUUID();
      const [a, b] = await Promise.all([refund(p.id, 1000, key), refund(p.id, 1000, key)]);
      expect(b).toEqual(a);
      expect(await h.probe.rows("paymentRefunds", { paymentId: p.id })).toHaveLength(1);
    });
  });

  describe("the sheet's draft", () => {
    it("the cashboxes, what is left, late and next, and the rights", async () => {
      const family = fam().overdue;
      const { branchId, currency } = boxFor(family);
      const d = await svc().finance.getPaymentDraft(family, year(), branchId);
      const o = d.options.find((x) => x.currency === currency);
      expect(o?.cashboxes.length).toBeGreaterThan(0);
      expect(o?.remainingMinor).toBe((await summary(family)).remainingMinor);
      expect(o?.overdueMinor).toBeGreaterThan(0);
      expect(d.canBackdate).toBe(false);
      expect(d.today).toBe(SEED_TODAY);
      await as("accountant");
      expect((await svc().finance.getPaymentDraft(family, year(), branchId)).canBackdate).toBe(true);
      await as("branchManager");
      await expectCode(svc().finance.getPaymentDraft(family, year(), branchId), "forbidden");
    });
  });

  describe("the receipt", () => {
    it("a reprint shows the copy frozen at payment, after renaming the grade and the guardian", async () => {
      const p = await svc().finance.createPayment(input(fam().threeKids, [{ method: "cash", amountMinor: 2000 }]));
      const frozen = structuredClone(p.receipt);
      if (!frozen) throw new Error("no receipt");
      const child = frozen.children[0];
      const grade = h.seed.db.grades.find((g) => g.name === child?.gradeName);
      if (!grade) throw new Error("no grade");

      await as("owner");
      await svc().academic.renameGrade(grade.id, { name: "اسم صف جديد" });
      await h.arrange.update("guardians", frozen.payer.guardianId, { fullName: "اسم ولي أمر جديد" });

      await as("financeAffairs");
      const view = await svc().finance.getReceipt(p.id);
      expect(view.payment.receipt).toEqual(frozen);
      // Beside the copy, the payer as they are now (the message goes to today's name and number).
      expect(view.payerName).toBe("اسم ولي أمر جديد");
    });

    it("opens with the same public link every time, what is held and what is left", async () => {
      const family = fam().threeKids;
      const p = await svc().finance.createPayment(input(family, [{ method: "cash", amountMinor: 2000 }]));
      const left = (await summary(family)).remainingMinor;
      for (let i = 0; i < 2; i++)
        expect(await svc().finance.getReceipt(p.id)).toMatchObject({
          verifyPath: `/r/${p.verificationToken}`,
          heldMinor: 2000,
          refundedMinor: 0,
          remainingNowMinor: left,
          remainingAfterCancelMinor: left + 2000,
          dayClosed: false,
          can: { cancel: true, cancelClosed: false, refund: false },
        });
      await as("accountant");
      expect((await svc().finance.getReceipt(p.id)).can).toEqual({ cancel: true, cancelClosed: true, refund: false });
      await h.arrange.financePolicy({ refundPolicy: "manual" });
      expect((await svc().finance.getReceipt(p.id)).can.refund).toBe(true);
    });

    it("what cancelling would reopen leaves out money that is only credit", async () => {
      const family = fam().threeKids;
      const left = (await summary(family)).remainingMinor;
      await h.arrange.financePolicy({ refundPolicy: "family_credit" });
      const p = await svc().finance.createPayment(input(family, [{ method: "cash", amountMinor: left + 5000 }]));
      expect(await svc().finance.getReceipt(p.id)).toMatchObject({ heldMinor: left + 5000, remainingNowMinor: 0, remainingAfterCancelMinor: left });
    });

    it("lists this year's earlier receipts", async () => {
      const family = fam().threeKids;
      const a = await svc().finance.createPayment(input(family, [{ method: "cash", amountMinor: 1000 }]));
      const b = await svc().finance.createPayment(input(family, [{ method: "cash", amountMinor: 1500 }]));
      const earlier = b.receipt?.earlierPayments ?? [];
      expect(earlier.at(-1)).toEqual({ number: a.number, receivedOn: SEED_TODAY, amountMinor: 1000 });
      expect(earlier.some((e) => e.number === b.number)).toBe(false);
    });

    it("a draft, an unknown id and another branch's receipt are not found", async () => {
      const draft = await svc().finance.createPayment(input(fam().threeKids, [{ method: "cash", amountMinor: 1000 }], { approve: false }));
      await expectCode(svc().finance.getReceipt(draft.id), "not_found");
      await expectCode(svc().finance.getReceipt(crypto.randomUUID()), "not_found");
      const away = h.seed.db.payments.find((p) => p.number !== null && p.branchId === h.seed.scenarios.branches.jeddah);
      await as("branchManager"); // Riyadh only
      await expectCode(svc().finance.getReceipt(away?.id ?? ""), "not_found");
    });
  });

  describe("the public check (no session)", () => {
    it("shows only what proves the receipt", async () => {
      const p = await svc().finance.createPayment(input(fam().threeKids, [{ method: "cash", amountMinor: 2500 }]));
      const v = await svc().publicReceipts.verify(p.verificationToken ?? "");
      expect(Object.keys(v).sort()).toEqual(["amount", "number", "payerFirstName", "receivedOn", "schoolName", "status"]);
      expect(v).toMatchObject({ status: "approved", number: p.number, receivedOn: SEED_TODAY, amount: { amountMinor: 2500, currency: p.currency } });
      expect(v.payerFirstName).not.toContain(" ");
      const text = JSON.stringify(v);
      expect(text).not.toContain(p.receipt?.payer.phone ?? "x");
      for (const c of p.receipt?.children ?? []) expect(text).not.toContain(c.fullName);
    });

    it("an unknown, a malformed or a guessed code finds nothing", async () => {
      const p = h.seed.db.payments.find((x) => x.number !== null);
      for (const code of [`1${"x".repeat(22)}`, "x".repeat(22), p?.number ?? "", p?.id ?? ""])
        await expectCode(svc().publicReceipts.verify(code), "not_found");
    });
  });

  describe("the receipts page", () => {
    it("filters by method, employee and status, searches by number and totals the period", async () => {
      await as("accountant");
      const family = fam().threeKids;
      const a = await svc().finance.createPayment(input(family, [{ method: "bank_transfer", amountMinor: 4000 }]));
      const draft = await svc().finance.createPayment(input(family, [{ method: "bank_transfer", amountMinor: 1000 }], { approve: false }));
      const today = { branchId: null, from: SEED_TODAY, to: SEED_TODAY, method: "bank_transfer" as const };
      const res = await svc().finance.listPayments({ ...today, receivedBy: h.seed.users.accountant });
      expect(res.items.map((x) => x.id)).toContain(a.id);
      expect(res.items.every((x) => x.methods.includes("bank_transfer"))).toBe(true);
      const total = res.items.filter((x) => x.status !== "cancelled").reduce((s, x) => s + x.total.amountMinor - x.refundedMinor, 0);
      expect(res.totals.reduce((s, t) => s + t.amountMinor, 0)).toBe(total);
      expect(res.receivers.some((r) => r.id === h.seed.users.accountant)).toBe(true);
      const byNumber = await svc().finance.listPayments({ branchId: null, search: a.number ?? "" });
      expect(byNumber.items.map((x) => x.id)).toEqual([a.id]);
      expect((await svc().finance.listPayments(today)).items.map((x) => x.id)).not.toContain(draft.id);
    });

    it("shows a branch manager their branch only, its employees included", async () => {
      await as("branchManager");
      const { riyadh, jeddah } = h.seed.scenarios.branches;
      const res = await svc().finance.listPayments({ branchId: null, pageSize: 200 });
      expect(res.items.length).toBeGreaterThan(0);
      expect(new Set(res.items.map((x) => x.branchId))).toEqual(new Set([riyadh]));
      expect((await svc().finance.listPayments({ branchId: jeddah })).items).toEqual([]);
      await as("teacher");
      await expectCode(svc().finance.listPayments({ branchId: null }), "forbidden");
    });
  });

  describe("receipt numbers by school year (DEC-039)", () => {
    it("count per (branch, school year); a holiday date takes the year before it", async () => {
      await as("accountant");
      const family = fam().threeKids;
      const cur = h.seed.db.academicYears.find((y) => y.isCurrent);
      if (!cur) throw new Error("no current year");
      const previous = h.seed.db.academicYears.find((y) => y.id === h.seed.scenarios.previousYear);
      if (!previous) throw new Error("no previous year");
      // The current year starts today, so yesterday falls between the two years.
      // Read now: the mock's own counters move with the payments below.
      const [lastOld, lastCur] = [previous, cur].map((y) => h.seed.db.paymentSequences[counterKey(boxFor(family).branchId, y.id)] ?? 0) as [number, number];
      await h.arrange.update("academicYears", cur.id, { startDate: SEED_TODAY });
      const yesterday = addDays(SEED_TODAY, -1); // in the gap
      const lines: Line[] = [{ method: "cash", amountMinor: 1000 }];
      const pay = (receivedOn: string) => svc().finance.createPayment(input(family, lines, { receivedOn }));
      const a = await pay(yesterday);
      const b = await pay(SEED_TODAY);
      const c = await pay(yesterday);
      const parts = (n: string | null) => (n ?? "").split("-");
      const curCode = yearCode({ startDate: SEED_TODAY, endDate: cur.endDate });
      expect(yearCode(previous)).not.toBe(curCode);
      expect([a, b, c].map((p) => parts(p.number)[2])).toEqual([yearCode(previous), curCode, yearCode(previous)]);
      // Independent counters: each year goes on from its own last number.
      expect([a, b, c].map((p) => Number(parts(p.number)[3]))).toEqual([lastOld + 1, lastCur + 1, lastOld + 2]);
    });
  });
});
