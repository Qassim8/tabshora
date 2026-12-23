/**
 * Receiving a payment (DEC-024/029/039/044) on both sides: the methods, mixed
 * totals, idempotency, the excess rule, backdating, the frozen receipt and the
 * numbers by school year. Bankak has its own file.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CreatePaymentInput, Id, PaymentLine, PaymentMethod } from "@/shared/schemas";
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
