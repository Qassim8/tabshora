/**
 * Bankak transfers paid in Sudanese pounds (DEC-034) on both sides: the
 * equivalent that reaches the account, the school-wide duplicate check, the
 * frozen pounds, rate and equivalent, and the drawer that never sees it.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CashDayClosing, CashMovement, CreatePaymentInput, Id, PaymentLine, SchoolSettings } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { SEED_TODAY } from "@/mocks/seed";
import { bankakEquivalentMinor } from "@/shared/bankak";
import { summarizeCashDay } from "@/shared/cashDay";
import { bankakNotes, receiptMessage, stripDirectionMarks } from "@/shared/messages";
import { parityTargets, type Parity } from "@/test/parity";

const rejection = async (p: Promise<unknown>) => {
  const err: unknown = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  return err as AppError;
};

describe.each(parityTargets)("Bankak (%s)", (_kind, make) => {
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

  const remaining = async (familyId: Id) => {
    const s = (await svc().finance.getFamily(familyId, year())).summaries[0];
    if (!s) throw new Error("no summary");
    return s.remainingMinor;
  };
  const chargeOf = (familyId: Id) =>
    h.seed.db.charges.find((x) => x.familyAccountId === familyId && x.academicYearId === year() && x.lifecycle === "active");
  const boxFor = (familyId: Id) => {
    const c = chargeOf(familyId);
    const box = h.seed.db.cashboxes.find((b) => b.branchId === c?.branchId && b.currency === c.currency);
    if (!c || !box) throw new Error("no cashbox");
    return { box, currency: c.currency };
  };
  const lineOf = async (paymentId: Id) => (await h.probe.rows<PaymentLine>("paymentLines", { paymentId }))[0];
  /** Another family of the same branch as `threeKids`, with something to pay. */
  const other = async () => {
    for (const f of Object.values(fam()))
      if (f !== fam().threeKids && chargeOf(f)?.branchId === chargeOf(fam().threeKids)?.branchId && (await remaining(f)) > 100_000) return f;
    throw new Error("no second family in the branch");
  };

  /** 150,000.00 pounds at 600 pounds for 1 unit = 250.00 in the account. */
  const bankak = (
    familyId: Id,
    over: {
      pounds?: number;
      rate?: string;
      equivalent?: number;
      reference?: string | null;
    } = {},
  ): CreatePaymentInput => {
    const { box, currency } = boxFor(familyId);
    const equivalent = over.equivalent ?? 25_000;
    return {
      idempotencyKey: crypto.randomUUID(),
      familyAccountId: familyId,
      cashboxId: box.id,
      currency,
      receivedOn: SEED_TODAY,
      notes: null,
      lines: [
        {
          method: "bankak_sdg",
          currency,
          amountMinor: equivalent,
          reference: over.reference === undefined ? "BK 1001-77" : over.reference,
          foreign: {
            currency: "SDG",
            amountMinor: over.pounds ?? 15_000_000,
            rate: over.rate ?? "600",
          },
        },
      ],
      totalMinor: equivalent,
      approve: true,
    };
  };

  describe("receiving a Bankak transfer", () => {
    it("puts the equivalent, and only it, on the family's account", async () => {
      const family = fam().threeKids;
      const before = (await remaining(family));
      const p = await svc().finance.createPayment(bankak(family));
      expect(p.status).toBe("approved");
      expect((await remaining(family))).toBe(before - 25_000);
      const line = await lineOf(p.id);
      expect(line?.amountMinor).toBe(25_000);
      expect(line?.foreign).toEqual({
        currency: "SDG",
        amountMinor: 15_000_000,
        rate: "600",
      });
      expect(p.receipt?.amountMinor).toBe(25_000);
    });

    it("keeps the operation number as one normalized number", async () => {
      const p = await svc().finance.createPayment(
        bankak(fam().threeKids, { reference: " bk 1001-77 " }),
      );
      expect((await lineOf(p.id))?.reference).toBe(
        "BK100177",
      );
    });

    it("needs the operation number, the pounds and a usable rate", async () => {
      const family = fam().threeKids;
      for (const bad of [
        bankak(family, { reference: null }),
        bankak(family, { reference: "  - " }),
        bankak(family, { rate: "0" }),
        bankak(family, { rate: "abc" }),
      ])
        expect((await rejection(svc().finance.createPayment(bad))).code).toBe(
          "validation",
        );
      const noPounds = bankak(family);
      const [line] = noPounds.lines;
      if (!line) throw new Error("no line");
      line.foreign = null;
      expect((await rejection(svc().finance.createPayment(noPounds))).code).toBe(
        "validation",
      );
    });

    it("is taken on its own, and the pounds belong to Bankak only", async () => {
      const family = fam().threeKids;
      const mixed = bankak(family);
      mixed.lines.push({
        method: "cash",
        currency: mixed.currency,
        amountMinor: 1_000,
        reference: null,
      });
      mixed.totalMinor = 26_000;
      expect((await rejection(svc().finance.createPayment(mixed))).code).toBe(
        "validation",
      );
      const cash = bankak(family);
      const [line] = cash.lines;
      if (!line) throw new Error("no line");
      line.method = "cash";
      expect((await rejection(svc().finance.createPayment(cash))).code).toBe(
        "validation",
      );
    });

    it("freezes the pounds, the rate and the equivalent at the edges of rounding", async () => {
      const family = fam().threeKids;
      // pounds (minor), rate, equivalent (minor): exactly half goes up, just under it does not.
      const edges: [number, string, number][] = [
        [300, "600", 1], // 0.5
        [899, "600", 1], // 1.498…
        [900, "600", 2], // 1.5
        [15_000_000, "598.5", 25_063], // 25062.656…
        [1_001, "3", 334], // 333.67
        [12_345_679, "612.345678", 20_161], // six decimals: 20161.29…
        [999_999_999, "99999.999999", 10_000], // 10000.0000…
      ];
      let paid = 0;
      const before = await (await remaining(family));
      for (const [i, [pounds, rate, equivalent]] of edges.entries()) {
        expect(bankakEquivalentMinor(pounds, rate, boxFor(family).currency), `${pounds} / ${rate}`).toBe(equivalent);
        const p = await svc().finance.createPayment(bankak(family, { pounds, rate, equivalent, reference: `EDGE${i}` }));
        const foreign = { currency: "SDG", amountMinor: pounds, rate };
        expect(p.receipt?.lines).toEqual([{ method: "bankak_sdg", amountMinor: equivalent, reference: `EDGE${i}`, foreign }]);
        expect(await lineOf(p.id)).toMatchObject({ amountMinor: equivalent, foreign });
        expect(p.receipt?.amountMinor).toBe(equivalent);
        paid += equivalent;
      }
      expect(await (await remaining(family))).toBe(before - paid);
    });

    it("an equivalent the collector corrected by hand is taken as typed (DEC-034)", async () => {
      const p = await svc().finance.createPayment(bankak(fam().threeKids, { equivalent: 24_990 }));
      expect(p.receipt?.lines[0]).toMatchObject({ amountMinor: 24_990, foreign: { amountMinor: 15_000_000, rate: "600" } });
    });

    it("the last rate is kept for the next payment, and moves no saved receipt", async () => {
      const lastRate = async () => (await h.probe.rows<SchoolSettings>("school"))[0]?.financePolicy.lastBankakRate;
      const p = await svc().finance.createPayment(bankak(fam().threeKids));
      expect(await lastRate()).toBe("600");
      await svc().finance.createPayment(bankak(await other(), { rate: "900.50", reference: "BK-2", pounds: 22_512_500 }));
      expect(await lastRate()).toBe("900.5");
      const [row] = await h.probe.rows<{ receipt: unknown }>("payments", { id: p.id });
      expect(row?.receipt).toEqual(p.receipt);
      expect(p.receipt?.lines[0]?.foreign?.rate).toBe("600");
      expect((await svc().finance.getReceipt(p.id)).payment.receipt).toEqual(p.receipt);
    });

    it("the next draft offers the last rate, and Bankak on a cashbox that takes transfers", async () => {
      const family = fam().threeKids;
      const draft = () => svc().finance.getPaymentDraft(family, year(), boxFor(family).box.branchId);
      const first = await draft();
      expect(first.lastBankakRate).toBeNull();
      expect(first.options.flatMap((o) => o.cashboxes.flatMap((c) => c.methods))).toContain("bankak_sdg");
      await svc().finance.createPayment(bankak(family, { rate: "612.5", pounds: 15_312_500 }));
      expect((await draft()).lastBankakRate).toBe("612.5");
    });

    it("says the pounds, the rate and the equivalent on one line, in print and in WhatsApp", async () => {
      const p = await svc().finance.createPayment(bankak(fam().threeKids));
      const receipt = p.receipt;
      if (!receipt) throw new Error("no receipt");
      const [note] = bankakNotes(receipt.lines, p.currency);
      expect(note).toContain("تحويل بنكك");
      expect(note).toMatch(/150[,٬]?000/);
      expect(note).toContain("600");
      expect(note).toMatch(/250/);
      const text = receiptMessage("شكراً {الاسم}", receipt, p);
      // The same line, its numbers isolated and right to left (DEC-043).
      expect(stripDirectionMarks(text).split("\n")).toContain(note);
      expect(text).toContain("\u200fتحويل بنكك");
      expect(text).toContain("\u2066600\u2069");
      expect(bankakNotes([{ ...receipt.lines[0]!, foreign: null }], p.currency)).toEqual([]);
    });
  });

  describe("the duplicate check", () => {
    it("refuses a number already used, anywhere in the school and however it is typed", async () => {
      const first = await svc().finance.createPayment(bankak(fam().threeKids));
      const e = await rejection(
        svc().finance.createPayment(
          bankak(await other(), { reference: "bk-1001 77" }),
        ),
      );
      expect(e.code).toBe("conflict");
      expect(e.message).toContain(first.number ?? "?");
    });

    it("cancelling the receipt frees its number; giving the money back does not", async () => {
      await h.arrange.financePolicy({ refundPolicy: "manual" });
      await as("accountant");
      const first = await svc().finance.createPayment(bankak(fam().threeKids));
      await svc().finance.refundPayment(first.id, { amountMinor: 25_000, reason: "أعيد التحويل كله" }, crypto.randomUUID());
      const taken = await rejection(svc().finance.createPayment(bankak(await other())));
      expect(taken.code).toBe("conflict");
      expect(taken.message).toContain(first.number);

      const second = await svc().finance.createPayment(bankak(fam().threeKids, { reference: "BK 1002" }));
      await svc().finance.cancelPayment(second.id, { reason: "أُدخل المبلغ خطأً" }, crypto.randomUUID());
      const again = await svc().finance.createPayment(bankak(await other(), { reference: "bk-1002" }));
      expect(again.status).toBe("approved");
      // Neither way touched the drawer.
      for (const id of [first.id, second.id])
        expect((await h.probe.rows<CashMovement>("cashMovements", { sourceId: id })).map((m) => m.method)).toEqual(["bankak_sdg", "bankak_sdg"]);
    });

    it("does not mix with the reference of an ordinary transfer", async () => {
      const family = fam().threeKids;
      const { box, currency } = boxFor(family);
      await svc().finance.createPayment({
        idempotencyKey: crypto.randomUUID(),
        familyAccountId: family,
        cashboxId: box.id,
        currency,
        receivedOn: SEED_TODAY,
        notes: null,
        lines: [
          {
            method: "bank_transfer",
            currency,
            amountMinor: 1_000,
            reference: "BK100177",
          },
        ],
        totalMinor: 1_000,
        approve: true,
      });
      const ok = await svc().finance.createPayment(bankak(await other()));
      expect(ok.status).toBe("approved");
    });
  });

  describe("the drawer", () => {
    const dayOf = async (cashboxId: Id, currency: string, date = SEED_TODAY) =>
      summarizeCashDay({
        date,
        currency,
        movements: await h.probe.rows<CashMovement>("cashMovements", { cashboxId }),
        closings: await h.probe.rows<CashDayClosing>("cashDayClosings", { cashboxId }),
        categoryOf: () => null,
      });

    it("never holds Bankak: it counts as a transfer and is listed apart", async () => {
      const family = fam().threeKids;
      const { box, currency } = boxFor(family);
      const before = await dayOf(box.id, currency);
      await svc().finance.createPayment(bankak(family));
      const after = await dayOf(box.id, currency);
      expect(after.expectedMinor).toBe(before.expectedMinor);
      expect(after.receipts.amountMinor).toBe(before.receipts.amountMinor);
      expect(after.nonCash.find((r) => r.method === "bankak_sdg")).toMatchObject({
        count: 1,
        inMinor: 25_000,
      });
    });

    it("is not stopped by a closed day, which only cash is: nothing is posted to the drawer", async () => {
      await as("accountant");
      const { db } = h.seed;
      const closing = db.cashDayClosings.find((c) => c.reopenedAt === null);
      if (!closing) throw new Error("the seed has no closed day");
      const family = db.charges.find(
        (c) => c.branchId === closing.branchId && c.familyAccountId !== "",
      )?.familyAccountId;
      if (!family) throw new Error("no family in the closed day's branch");
      const { box, currency } = boxFor(family);
      const sameBox = box.id === closing.cashboxId ? box : null;
      const cashBefore = sameBox
        ? (await dayOf(sameBox.id, currency, closing.date)).expectedMinor
        : null;
      const p = await svc().finance.createPayment({
        ...bankak(family),
        receivedOn: closing.date,
      });
      expect(p.status).toBe("approved");
      if (sameBox)
        expect((await dayOf(sameBox.id, currency, closing.date)).expectedMinor).toBe(
          cashBefore,
        );
    });
  });
});
