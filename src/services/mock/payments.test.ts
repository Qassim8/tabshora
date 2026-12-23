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

