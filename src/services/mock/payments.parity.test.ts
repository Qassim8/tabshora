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
