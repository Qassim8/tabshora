/**
 * Receiving a payment and its receipt (DEC-023/024/027): the four methods,
 * mixed totals, idempotency, the excess rule, backdating, cancelling,
 * refunds, the frozen receipt and the public verification page.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { CreatePaymentInput, Id, PaymentMethod } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { familySummaries } from "@/mocks/ops/family";
import { resetDb } from "@/mocks/db";
import { SEED_NOW, SEED_TODAY, type Seed } from "@/mocks/seed";
import type { MockDb } from "@/mocks/types";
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
const expectCode = async (p: Promise<unknown>, code: AppError["code"]) =>
  expect((await rejection(p)).code).toBe(code);

const summary = (familyId: Id) => {
  const s = familySummaries(db, familyId, SEED_TODAY, year())[0];
  if (!s) throw new Error("no summary");
  return s;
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
  return { box, currency: c.currency, branchId: c.branchId };
};

type Line = { method: PaymentMethod; amountMinor: number; reference?: string };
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
  it("the sheet's draft: cashboxes, what is left, late and next, and the rights", async () => {
    const family = fam().overdue;
    const { branchId, currency } = boxFor(family);
    const d = await svc.finance.getPaymentDraft(family, year(), branchId);
    const o = d.options.find((x) => x.currency === currency);
    expect(o?.cashboxes.length).toBeGreaterThan(0);
    expect(o?.remainingMinor).toBe(summary(family).remainingMinor);
    expect(o?.overdueMinor).toBeGreaterThan(0);
    expect(d.canBackdate).toBe(false);
    expect(d.today).toBe(SEED_TODAY);
    as("accountant");
    expect(
      (await svc.finance.getPaymentDraft(family, year(), branchId)).canBackdate,
    ).toBe(true);
    as("branchManager");
    await expectCode(
      svc.finance.getPaymentDraft(family, year(), branchId),
      "forbidden",
    );
  });
  it("a school with no school year cannot number a receipt", async () => {
    as("accountant");
    db.academicYears.length = 0;
    await expect(
      svc.finance.createPayment(
        input(fam().threeKids, [{ method: "cash", amountMinor: 1000 }]),
      ),
    ).rejects.toThrow();
  });
});

describe("the receipt", () => {
  it("a reprint shows the copy frozen at payment, after renaming the grade and the guardian", async () => {
    const family = fam().threeKids;
    const p = await svc.finance.createPayment(
      input(family, [{ method: "cash", amountMinor: 2000 }]),
    );
    const frozen = p.receipt;
    if (!frozen) throw new Error("no receipt");
    const child = frozen.children[0];
    const grade = db.grades.find((g) => g.name === child?.gradeName);
    const guardian = db.guardians.find((g) => g.id === frozen.payer.guardianId);
    if (!grade || !guardian) throw new Error("no grade/guardian");

    as("owner");
    await svc.academic.renameGrade(grade.id, { name: "اسم صف جديد" });
    guardian.fullName = "اسم ولي أمر جديد";

    as("financeAffairs");
    const view = await svc.finance.getReceipt(p.id);
    expect(view.payment.receipt?.children[0]?.gradeName).toBe(child?.gradeName);
    expect(view.payment.receipt?.payer.fullName).toBe(frozen.payer.fullName);
    expect(view.payment.receipt).toEqual(frozen);
  });

  it("lists this year's earlier receipts and the next payment date", async () => {
    const family = fam().threeKids;
    const a = await svc.finance.createPayment(
      input(family, [{ method: "cash", amountMinor: 1000 }]),
    );
    const b = await svc.finance.createPayment(
      input(family, [{ method: "cash", amountMinor: 1500 }]),
    );
    const earlier = b.receipt?.earlierPayments ?? [];
    expect(earlier.at(-1)).toEqual({
      number: a.number,
      receivedOn: SEED_TODAY,
      amountMinor: 1000,
    });
    expect(earlier.some((e) => e.number === b.number)).toBe(false);
  });
});

describe("verification page (public)", () => {
  it("shows only what proves the receipt, without a session", async () => {
    const p = await svc.finance.createPayment(
      input(fam().threeKids, [{ method: "cash", amountMinor: 2500 }]),
    );
    actor = null;
    const v = await svc.publicReceipts.verify(p.verificationToken ?? "");
    expect(Object.keys(v).sort()).toEqual(
      [
        "amount",
        "number",
        "payerFirstName",
        "receivedOn",
        "schoolName",
        "status",
      ].sort(),
    );
    expect(v.status).toBe("approved");
    expect(v.amount.amountMinor).toBe(2500);
    expect(v.payerFirstName).not.toContain(" ");
    const text = JSON.stringify(v);
    expect(text).not.toContain(p.receipt?.payer.phone ?? "x");
    for (const c of p.receipt?.children ?? [])
      expect(text).not.toContain(c.fullName);
  });

  it("an unknown or guessed token finds nothing", async () => {
    actor = null;
    await expectCode(svc.publicReceipts.verify("x".repeat(22)), "not_found");
    const p = db.payments.find((x) => x.number !== null);
    await expectCode(svc.publicReceipts.verify(p?.number ?? ""), "not_found");
  });
});

describe("cancelling a receipt", () => {
  it("restores the balances, keeps the number, says «ملغى» and never twice", async () => {
    const family = fam().threeKids;
    const before = summary(family).remainingMinor;
    const p = await svc.finance.createPayment(
      input(family, [{ method: "cash", amountMinor: 7000 }]),
    );
    await svc.finance.cancelPayment(p.id, { reason: "خطأ في المبلغ" }, crypto.randomUUID());
    expect(summary(family).remainingMinor).toBe(before);
    const row = db.payments.find((x) => x.id === p.id);
    expect(row?.number).toBe(p.number);
    expect(row?.status).toBe("cancelled");
    expect((await svc.publicReceipts.verify(p.verificationToken ?? "")).status).toBe(
      "cancelled",
    );
    await expectCode(
      svc.finance.cancelPayment(p.id, { reason: "مرة ثانية" }, crypto.randomUUID()),
      "conflict",
    );
    // The next receipt takes a new number: the cancelled one is never reused.
    const q = await svc.finance.createPayment(
      input(family, [{ method: "cash", amountMinor: 1000 }]),
    );
    expect(q.number).not.toBe(p.number);
  });
});

describe("refunds", () => {
  it("are not offered or allowed under refundPolicy = none", async () => {
    as("accountant");
    const family = fam().threeKids;
    const p = await svc.finance.createPayment(
      input(family, [{ method: "cash", amountMinor: 3000 }]),
    );
    expect((await svc.finance.getReceipt(p.id)).can.refund).toBe(false);
    expect(
      (await svc.finance.getFamily(family, year())).can.refundPayment,
    ).toBe(false);
    await expectCode(
      svc.finance.refundPayment(p.id, { amountMinor: 1000, reason: "طلب" }, crypto.randomUUID()),
      "conflict",
    );
  });

  it("manual: part then the rest, money out of the cashbox, owed again; then no cancel", async () => {
    db.school.financePolicy.refundPolicy = "manual";
    as("financeAffairs");
    const family = fam().threeKids;
    const p = await svc.finance.createPayment(
      input(family, [{ method: "cash", amountMinor: 3000 }]),
    );
    await expectCode(
      svc.finance.refundPayment(p.id, { amountMinor: 1000, reason: "طلب" }, crypto.randomUUID()),
      "forbidden",
    );
    as("accountant");
    expect((await svc.finance.getReceipt(p.id)).can.refund).toBe(true);
    const left = summary(family).remainingMinor;
    await svc.finance.refundPayment(p.id, {
      amountMinor: 1000,
      reason: "انسحاب ابن",
    }, crypto.randomUUID());
    expect(summary(family).remainingMinor).toBe(left + 1000);
    expect(
      db.cashMovements.some(
        (m) => m.sourceId === p.id && m.kind === "refund" && m.direction === "out",
      ),
    ).toBe(true);
    await expectCode(
      svc.finance.refundPayment(p.id, { amountMinor: 2500, reason: "زيادة" }, crypto.randomUUID()),
      "validation",
    );
    await expectCode(
      svc.finance.cancelPayment(p.id, { reason: "إلغاء" }, crypto.randomUUID()),
      "conflict",
    );
    await svc.finance.refundPayment(p.id, {
      amountMinor: 2000,
      reason: "الباقي",
    }, crypto.randomUUID());
    expect(db.payments.find((x) => x.id === p.id)?.status).toBe("refunded");
    expect(summary(family).remainingMinor).toBe(left + 3000);
  });
});

describe("the receipts page", () => {
  it("filters by method, employee and status, searches by number and totals the period", async () => {
    as("accountant");
    const family = fam().threeKids;
    const a = await svc.finance.createPayment(
      input(family, [{ method: "bank_transfer", amountMinor: 4000 }]),
    );
    const res = await svc.finance.listPayments({
      branchId: null,
      from: SEED_TODAY,
      to: SEED_TODAY,
      method: "bank_transfer",
      receivedBy: seed.users.accountant,
    });
    expect(res.items.map((x) => x.id)).toContain(a.id);
    expect(res.items.every((x) => x.methods.includes("bank_transfer"))).toBe(
      true,
    );
    const total = res.items
      .filter((x) => x.status !== "cancelled")
      .reduce((s, x) => s + x.total.amountMinor - x.refundedMinor, 0);
    expect(res.totals.reduce((s, t) => s + t.amountMinor, 0)).toBe(total);
    expect(res.receivers.some((r) => r.id === seed.users.accountant)).toBe(
      true,
    );
    const byNumber = await svc.finance.listPayments({
      branchId: null,
      search: a.number ?? "",
    });
    expect(byNumber.items.map((x) => x.id)).toEqual([a.id]);
    expect(res.items.some((x) => x.status === "draft")).toBe(false);
  });
});
