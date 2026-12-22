/**
 * Bankak transfers paid in Sudanese pounds (DEC-032): the equivalent that
 * reaches the account, the school-wide duplicate check, the receipt that
 * does not move with the rate, and the drawer that never sees it.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { CreatePaymentInput, Id } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { familySummaries } from "@/mocks/ops/family";
import { resetDb } from "@/mocks/db";
import { SEED_NOW, SEED_TODAY, type Seed } from "@/mocks/seed";
import type { MockDb } from "@/mocks/types";
import { summarizeCashDay } from "@/shared/cashDay";
import {
  bankakNotes,
  receiptMessage,
  stripDirectionMarks,
} from "@/shared/messages";
import { createMockServices } from ".";

let seed: Seed;
let db: MockDb;
let actor: Id | null;

const make = () =>
  createMockServices({
    getDb: () => db,
    getActorId: () => actor,
    minDelay: 0,
    maxDelay: 0,
    now: () => new Date(SEED_NOW),
  });
let svc = make();
const as = (who: keyof Seed["users"]) => {
  actor = seed.users[who];
};
const year = () => seed.scenarios.currentYear;
const fam = () => seed.scenarios.families;

beforeEach(() => {
  seed = resetDb("all");
  db = seed.db;
  svc = make();
  as("financeAffairs");
});

const rejection = async (p: Promise<unknown>) => {
  const err: unknown = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  return err as AppError;
};

const remaining = (familyId: Id) => {
  const s = familySummaries(db, familyId, SEED_TODAY, year())[0];
  if (!s) throw new Error("no summary");
  return s.remainingMinor;
};

const boxFor = (familyId: Id) => {
  const c = db.charges.find(
    (x) =>
      x.familyAccountId === familyId &&
      x.academicYearId === year() &&
      x.lifecycle === "active",
  );
  const box = db.cashboxes.find(
    (b) => b.branchId === c?.branchId && b.currency === c.currency,
  );
  if (!c || !box) throw new Error("no cashbox");
  return { box, currency: c.currency };
};

const branchOf = (familyId: Id) =>
  db.charges.find((c) => c.familyAccountId === familyId)?.branchId;
/** Another family of the same branch as `threeKids`, with something to pay. */
const other = () => {
  const id = Object.values(fam()).find(
    (f) =>
      f !== fam().threeKids &&
      branchOf(f) === branchOf(fam().threeKids) &&
      remaining(f) > 100_000,
  );
  if (!id) throw new Error("no second family in the branch");
  return id;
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
    const before = remaining(family);
    const p = await svc.finance.createPayment(bankak(family));
    expect(p.status).toBe("approved");
    expect(remaining(family)).toBe(before - 25_000);
    const line = db.paymentLines.find((l) => l.paymentId === p.id);
    expect(line?.amountMinor).toBe(25_000);
    expect(line?.foreign).toEqual({
      currency: "SDG",
      amountMinor: 15_000_000,
      rate: "600",
    });
    expect(p.receipt?.amountMinor).toBe(25_000);
  });

  it("keeps the operation number as one normalized number", async () => {
    const p = await svc.finance.createPayment(
      bankak(fam().threeKids, { reference: " bk 1001-77 " }),
    );
    expect(db.paymentLines.find((l) => l.paymentId === p.id)?.reference).toBe(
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
      expect((await rejection(svc.finance.createPayment(bad))).code).toBe(
        "validation",
      );
    const noPounds = bankak(family);
    const [line] = noPounds.lines;
    if (!line) throw new Error("no line");
    line.foreign = null;
    expect((await rejection(svc.finance.createPayment(noPounds))).code).toBe(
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
    expect((await rejection(svc.finance.createPayment(mixed))).code).toBe(
      "validation",
    );
    const cash = bankak(family);
    const [line] = cash.lines;
    if (!line) throw new Error("no line");
    line.method = "cash";
    expect((await rejection(svc.finance.createPayment(cash))).code).toBe(
      "validation",
    );
  });
});

describe("the duplicate check", () => {
  it("refuses a number already used, anywhere in the school and however it is typed", async () => {
    const first = await svc.finance.createPayment(bankak(fam().threeKids));
    const e = await rejection(
      svc.finance.createPayment(
        bankak(other(), { reference: "bk-1001 77" }),
      ),
    );
    expect(e.code).toBe("conflict");
    expect(e.message).toContain(first.number ?? "?");
  });

  it("frees the number when the receipt is cancelled", async () => {
    const first = await svc.finance.createPayment(bankak(fam().threeKids));
    await svc.finance.cancelPayment(first.id, { reason: "أُدخل المبلغ خطأً" }, crypto.randomUUID());
    const again = await svc.finance.createPayment(
      bankak(other(), { reference: "BK 1001-77" }),
    );
    expect(again.status).toBe("approved");
  });

  it("does not mix with the reference of an ordinary transfer", async () => {
    const family = fam().threeKids;
    const { box, currency } = boxFor(family);
    await svc.finance.createPayment({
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
    const ok = await svc.finance.createPayment(bankak(other()));
    expect(ok.status).toBe("approved");
  });
});

describe("the receipt", () => {
  it("keeps the pounds, the rate and the equivalent as they were, whatever the rate becomes", async () => {
    const family = fam().threeKids;
    const p = await svc.finance.createPayment(bankak(family));
    const frozen = structuredClone(p.receipt);
    if (!frozen) throw new Error("no receipt");
    expect(frozen.lines[0]?.foreign).toEqual({
      currency: "SDG",
      amountMinor: 15_000_000,
      rate: "600",
    });

    // The next payment is at another rate: the setting moves, the receipt not.
    await svc.finance.createPayment(
      bankak(other(), { rate: "900", reference: "BK-2", pounds: 22_500_000 }),
    );
    expect(db.school.financePolicy.lastBankakRate).toBe("900");
    const view = await svc.finance.getReceipt(p.id);
    expect(view.payment.receipt).toEqual(frozen);
  });

  it("says the pounds, the rate and the equivalent on one line, in print and in WhatsApp", async () => {
    const p = await svc.finance.createPayment(bankak(fam().threeKids));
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

describe("the last rate", () => {
  it("is saved with each payment and offered on the next draft", async () => {
    const family = fam().threeKids;
    as("financeAffairs");
    const { branchId } = db.cashboxes.find((b) => b.id === boxFor(family).box.id)!;
    expect(
      (await svc.finance.getPaymentDraft(family, year(), branchId)).lastBankakRate,
    ).toBeNull();
    await svc.finance.createPayment(bankak(family, { rate: "612.5", pounds: 15_312_500 }));
    expect(
      (await svc.finance.getPaymentDraft(family, year(), branchId)).lastBankakRate,
    ).toBe("612.5");
  });

  it("a cashbox that takes transfers is offered Bankak", async () => {
    const family = fam().threeKids;
    const { box } = boxFor(family);
    const { branchId } = box;
    const draft = await svc.finance.getPaymentDraft(family, year(), branchId);
    const methods = draft.options.flatMap((o) => o.cashboxes.flatMap((c) => c.methods));
    expect(methods).toContain("bankak_sdg");
  });
});

describe("the drawer", () => {
  const dayOf = (boxId: Id, currency: string, date = SEED_TODAY) =>
    summarizeCashDay({
      date,
      currency,
      movements: db.cashMovements.filter((m) => m.cashboxId === boxId),
      closings: db.cashDayClosings.filter((c) => c.cashboxId === boxId),
      categoryOf: () => null,
    });

  it("never holds Bankak: it counts as a transfer and is listed apart", async () => {
    const family = fam().threeKids;
    const { box, currency } = boxFor(family);
    const before = dayOf(box.id, currency);
    await svc.finance.createPayment(bankak(family));
    const after = dayOf(box.id, currency);
    expect(after.expectedMinor).toBe(before.expectedMinor);
    expect(after.receipts.amountMinor).toBe(before.receipts.amountMinor);
    expect(after.nonCash.find((r) => r.method === "bankak_sdg")).toMatchObject({
      count: 1,
      inMinor: 25_000,
    });
  });

  it("is not stopped by a closed day, which only cash is: nothing is posted to the drawer", async () => {
    as("accountant");
    const closing = db.cashDayClosings.find((c) => c.reopenedAt === null);
    if (!closing) throw new Error("the seed has no closed day");
    const family = db.charges.find(
      (c) => c.branchId === closing.branchId && c.familyAccountId !== "",
    )?.familyAccountId;
    if (!family) throw new Error("no family in the closed day's branch");
    const { box, currency } = boxFor(family);
    const sameBox = box.id === closing.cashboxId ? box : null;
    const cashBefore = sameBox
      ? dayOf(sameBox.id, currency, closing.date).expectedMinor
      : null;
    const p = await svc.finance.createPayment({
      ...bankak(family),
      receivedOn: closing.date,
    });
    expect(p.status).toBe("approved");
    if (sameBox)
      expect(dayOf(sameBox.id, currency, closing.date).expectedMinor).toBe(
        cashBefore,
      );
  });
});
