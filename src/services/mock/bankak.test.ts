/**
 * Bankak transfers paid in Sudanese pounds (DEC-032): the equivalent that
 * reaches the account, the school-wide duplicate check, the receipt that
 * does not move with the rate, and the drawer that never sees it.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { CreatePaymentInput, Id } from "@/shared/schemas";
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

describe("the duplicate check", () => {

  it("frees the number when the receipt is cancelled", async () => {
    const first = await svc.finance.createPayment(bankak(fam().threeKids));
    await svc.finance.cancelPayment(first.id, { reason: "أُدخل المبلغ خطأً" }, crypto.randomUUID());
    const again = await svc.finance.createPayment(
      bankak(other(), { reference: "BK 1001-77" }),
    );
    expect(again.status).toBe("approved");
  });

});

