/**
 * What only the mock can set up: a school with no school year (the server's
 * seed always has one). The rest is in payments.parity.test.ts, on both sides.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { CreatePaymentInput, Id, PaymentMethod } from "@/shared/schemas";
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
