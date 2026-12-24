/**
 * Bankak in a branch's own operating currency (DEC-034): the equivalent, the
 * frozen line, the receipt's note and the WhatsApp text all follow the branch,
 * whether it is in Egyptian pounds (another currency than the school's) or in
 * riyals. On the mock and on the server.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CashMovement, CreatePaymentInput, Id } from "@/shared/schemas";
import { SEED_TODAY } from "@/mocks/seed";
import { bankakEquivalentMinor } from "@/shared/bankak";
import { registerCurrencies } from "@/shared/money";
import { bankakNotes, receiptMessage, stripDirectionMarks } from "@/shared/messages";
import { splitFullName } from "@/shared/names";
import { parityTargets, type Parity } from "@/test/parity";

const EGP = { code: "EGP", nameAr: "جنيه مصري", symbol: "ج.م", decimals: 2, isActive: true };
const SDG = { code: "SDG", nameAr: "جنيه سوداني", symbol: "ج.س", decimals: 2, isActive: true };

/** 23,000.00 Sudanese pounds in each: 100.00 Egyptian pounds, or 8.52 riyals (half-up). */
const CASES = [
  { currency: "EGP", symbol: "ج.م", rate: "230", equivalent: 10_000 },
  { currency: "SAR", symbol: "ر.س", rate: "2700", equivalent: 852 },
] as const;
const POUNDS = 2_300_000;

describe.each(parityTargets)("Bankak in the branch's currency (%s)", (_kind, make) => {
  let h: Parity;
  const svc = () => h.services;
  const year = () => h.seed.scenarios.currentYear;

  beforeEach(async () => {
    h = await make();
    await h.as("owner");
    // The demo catalog has neither pound; a real installation has both.
    registerCurrencies([...h.seed.db.currencies, EGP, SDG]);
    await h.arrange.insert("currencies", EGP);
    await h.arrange.insert("exchangeRates", {
      id: crypto.randomUUID(),
      baseCurrency: "EGP",
      quoteCurrency: "SAR",
      rate: "0.075",
      effectiveFrom: "2026-01-01",
      enteredBy: h.seed.users.owner,
      createdAt: "2026-01-01T09:00:00+03:00",
    });
  });
  afterEach(() => h.close());

  /** A new branch in `currency` with one family owing 1,000.00 there. */
  const familyIn = async (currency: string) => {
    const branch = await svc().school.createBranch({
      name: `فرع ${currency}`,
      code: `B${currency}`,
      address: null,
      phone: null,
      managerEmployeeId: null,
      genderPolicy: "mixed",
      timezone: null,
      defaultCountryCode: null,
      operatingCurrency: currency,
    });
    const section = await svc().academic.createSection({
      branchId: branch.id,
      academicYearId: year(),
      gradeId: h.seed.db.grades[0]?.id ?? "",
      name: "أ",
      capacity: null,
      gender: "mixed",
      room: null,
    });
    const feeItemId = h.seed.db.feeItems.find((i) => i.kind === "tuition")?.id ?? "";
    const res = await svc().students.registerFamily({
      idempotencyKey: crypto.randomUUID(),
      guardian: {
        mode: "new",
        confirmDuplicatePhone: false,
        data: {
          fullName: "محمد أحمد عثمان",
          phone: "0507774444",
          altPhone: null,
          email: null,
          address: null,
          preferredContact: "whatsapp",
        },
      },
      relation: "father",
      children: [
        {
          student: {
            ...splitFullName("سارة محمد أحمد عثمان"),
            gender: "female",
            birthDate: "2016-01-01",
            phone: null,
            photoAttachmentId: null,
            notes: null,
          },
          placement: { academicYearId: year(), sectionId: section.id, startDate: SEED_TODAY },
        },
      ],
      fees: {
        children: [{ items: [{ feeItemId, amountMinor: 100_000 }], applySiblingDiscount: false }],
        schedule: "default",
        scheduleLines: null,
      },
    });
    if (!res.familyAccountId) throw new Error("no family account");
    return { branchId: branch.id, familyId: res.familyAccountId };
  };

  const draftOf = (f: { familyId: Id; branchId: Id }) => svc().finance.getPaymentDraft(f.familyId, year(), f.branchId);

  const bankak = (familyId: Id, cashboxId: Id, currency: string, equivalent: number, rate: string): CreatePaymentInput => ({
    idempotencyKey: crypto.randomUUID(),
    familyAccountId: familyId,
    cashboxId,
    currency,
    receivedOn: SEED_TODAY,
    notes: null,
    lines: [
      {
        method: "bankak_sdg",
        currency,
        amountMinor: equivalent,
        reference: `BK${currency}`,
        foreign: { currency: "SDG", amountMinor: POUNDS, rate },
      },
    ],
    totalMinor: equivalent,
    approve: true,
  });

  describe.each(CASES)("a $currency branch at $rate", ({ currency, symbol, rate, equivalent }) => {
    it("takes the equivalent in the branch's currency and says so on the receipt and in the message", async () => {
      const f = await familyIn(currency);
      const [option] = (await draftOf(f)).options;
      const box = option?.cashboxes[0];
      if (!option || !box) throw new Error("no cashbox");
      expect(option.currency).toBe(currency);
      expect(bankakEquivalentMinor(POUNDS, rate, option.currency)).toBe(equivalent);

      const p = await svc().finance.createPayment(bankak(f.familyId, box.id, currency, equivalent, rate));
      const receipt = p.receipt;
      if (!receipt) throw new Error("no receipt");

      const foreign = { currency: "SDG", amountMinor: POUNDS, rate };
      expect(p.currency).toBe(currency);
      expect(receipt.amountMinor).toBe(equivalent);
      expect(receipt.lines).toEqual([{ method: "bankak_sdg", amountMinor: equivalent, reference: `BK${currency}`, foreign }]);
      expect((await svc().finance.getReceipt(p.id)).payment.receipt).toEqual(receipt);
      expect((await svc().finance.getFamily(f.familyId, year())).summaries[0]).toMatchObject({
        currency,
        remainingMinor: 100_000 - equivalent,
      });
      const movements = await h.probe.rows<CashMovement>("cashMovements", { sourceId: p.id });
      expect(movements.map((m) => [m.currency, m.amountMinor, m.method])).toEqual([[currency, equivalent, "bankak_sdg"]]);
      const list = await svc().finance.listPayments({ branchId: f.branchId, page: 1, pageSize: 10 });
      expect(list.totals).toEqual([{ currency, amountMinor: equivalent, count: 1 }]);

      const [note] = bankakNotes(receipt.lines, p.currency);
      // Sudanese pounds for one unit of the branch's currency, then the equivalent in it.
      expect(note).toContain(`بسعر ${rate} ج.س لكل 1 ${symbol} = `);
      expect(note?.split("= ")[1]).toContain(symbol);
      const text = stripDirectionMarks(receiptMessage(h.seed.db.school.messageTemplates.receipt, receipt, p));
      expect(text.split("\n")).toContain(note);
      if (currency !== "SAR") expect(text).not.toMatch(/ر\.س|ريال|SAR/);
    });
  });

  it("does not suggest another currency's rate on the next payment", async () => {
    const f = await familyIn("EGP");
    const [option] = (await draftOf(f)).options;
    await svc().finance.createPayment(bankak(f.familyId, option?.cashboxes[0]?.id ?? "", "EGP", 10_000, "230"));
    expect((await draftOf(f)).lastBankakRate).toBeNull();
    const schoolBranch = await svc().finance.getPaymentDraft(
      h.seed.scenarios.families.threeKids,
      year(),
      h.seed.scenarios.branches.riyadh,
    );
    expect(schoolBranch.lastBankakRate).toBeNull();
  });
});
