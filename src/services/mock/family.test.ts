import { beforeEach, describe, expect, it } from "vitest";
import type { Charge, Id } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import {
  ADJUSTMENT_EXCEEDS_FAMILY_PAID,
  CANCEL_EXCEEDS_FAMILY_PAID,
  PAYMENT_EXCEEDS_BALANCE,
  balanceOfCharge,
  percentOf,
} from "@/shared/finance";
import {
  CREDIT_REASON,
  REALLOCATION_REASON,
  childrenOfFamily,
  payerGuardianId,
  familySummaries,
  ledgerOf,
  unpaidChargesOf,
} from "@/mocks/ops/family";
import { counterKey, receiptYearOf } from "@/shared/receiptNumber";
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

const reset = () => {
  seed = resetDb("all");
  db = seed.db;
  svc = make();
  as("owner");
};
beforeEach(reset);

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

/** Live (approved, not reversed) money on a charge. */
const paidOn = (chargeId: Id) =>
  ledgerOf(db, chargeOf(chargeId).familyAccountId)
    .allocations.filter((a) => a.chargeId === chargeId)
    .reduce((s, a) => s + a.amountMinor, 0);
const chargeOf = (id: Id): Charge => {
  const c = db.charges.find((x) => x.id === id);
  if (!c) throw new Error("no charge");
  return c;
};
const netOf = (c: Charge) =>
  c.amountMinor +
  db.chargeAdjustments
    .filter((a) => a.chargeId === c.id)
    .reduce((s, a) => s + a.amountMinor, 0);
const yearCharges = (familyId: Id) =>
  db.charges.filter(
    (c) =>
      c.familyAccountId === familyId &&
      c.academicYearId === year() &&
      c.lifecycle === "active",
  );
const summary = (familyId: Id) => {
  const s = familySummaries(db, familyId, SEED_TODAY, year())[0];
  if (!s) throw new Error("no summary");
  return s;
};
/** A cashbox of the branch and currency the family is charged in. */
const boxFor = (familyId: Id) => {
  const c = yearCharges(familyId)[0];
  const box = db.cashboxes.find(
    (b) => b.branchId === c?.branchId && b.currency === c.currency,
  );
  if (!c || !box) throw new Error("no cashbox");
  return { box, currency: c.currency, branchId: c.branchId };
};
const payment = (familyId: Id, amountMinor: number, approve = true) => {
  const { box, currency } = boxFor(familyId);
  return {
    idempotencyKey: crypto.randomUUID(),
    familyAccountId: familyId,
    cashboxId: box.id,
    currency,
    receivedOn: SEED_TODAY,
    notes: null,
    lines: [
      { method: "cash" as const, currency, amountMinor, reference: null },
    ],
    approve,
  };
};
const cashBalance = async (cashboxId: Id) =>
  (await svc.cash.listCashboxes({ branchId: null })).find(
    (c) => c.id === cashboxId,
  )?.balance.amountMinor;

/** A covered charge in a family whose siblings still owe at least `room`. */
const coveredChargeWithRoom = (familyId: Id, room: number) => {
  const c = yearCharges(familyId).find(
    (x) => x.studentId !== null && paidOn(x.id) >= room,
  );
  if (!c || summary(familyId).remainingMinor < room)
    throw new Error("no covered charge with room");
  return c;
};

describe("seed", () => {
  it("every charge satisfies the no-credit invariant", () => {
    for (const c of db.charges) {
      const { adjustments, allocations } = ledgerOf(db, c.familyAccountId);
      expect(() => balanceOfCharge(c, adjustments, allocations)).not.toThrow();
    }
  });

  it("has the finance scenarios", () => {
    expect(childrenOfFamily(db, must(fam().threeKids))).toHaveLength(3);
    expect(childrenOfFamily(db, must(fam().fourKids))).toHaveLength(4);
    expect(summary(fam().overdue).overdueMinor).toBeGreaterThan(0);
    expect(summary(fam().paid).remainingMinor).toBe(0);
    expect(summary(fam().noSchedule).hasSchedule).toBe(false);
    expect(
      db.charges.some(
        (c) =>
          c.familyAccountId === fam().openingBalance &&
          c.kind === "opening_balance",
      ),
    ).toBe(true);
  });
});

function must(familyId: Id) {
  const f = db.familyAccounts.find((x) => x.id === familyId);
  if (!f) throw new Error("no family");
  return f;
}

describe("family payments", () => {
  it("is idempotent on idempotencyKey", async () => {
    as("accountant");
    const input = payment(fam().threeKids, 10000);
    const before = db.payments.length;
    const a = await svc.finance.createPayment(input);
    const b = await svc.finance.createPayment(input);
    expect(b.id).toBe(a.id);
    expect(b.number).toBe(a.number);
    expect(db.payments.length).toBe(before + 1);
  });

  it("numbers and allocates only on approval; a draft holds no allocation", async () => {
    as("accountant");
    const { branchId } = boxFor(fam().threeKids);
    const year = receiptYearOf(db.academicYears, SEED_TODAY);
    const seq = db.paymentSequences[counterKey(branchId, year?.id ?? "")] ?? 0;
    const draft = await svc.finance.createPayment(
      payment(fam().threeKids, 1000, false),
    );
    expect(draft.number).toBeNull();
    expect(db.paymentAllocations.some((a) => a.paymentId === draft.id)).toBe(
      false,
    );
    await svc.finance.createPayment(payment(fam().threeKids, 1000, false));
    const approved = await svc.finance.approvePayment(draft.id);
    expect(approved.number).toMatch(
      new RegExp(`${String(seq + 1).padStart(6, "0")}$`),
    );
    expect(
      db.paymentAllocations
        .filter((a) => a.paymentId === draft.id)
        .reduce((s, a) => s + a.amountMinor, 0),
    ).toBe(1000);
  });

  it("allocates the opening balance first, then the oldest charges", async () => {
    as("accountant");
    const family = fam().threeKids;
    const { branchId } = boxFor(family);
    const opening = await svc.finance.addOpeningBalance({
      familyAccountId: family,
      branchId,
      amountMinor: 30000,
      description: "رصيد سابق من النظام القديم",
    });
    const p = await svc.finance.createPayment(payment(family, 20000));
    const rows = db.paymentAllocations.filter((a) => a.paymentId === p.id);
    expect(rows).toEqual([
      expect.objectContaining({ chargeId: opening.id, amountMinor: 20000 }),
    ]);
  });

  it("cancelling restores the family and cashbox balances without deleting rows", async () => {
    as("accountant");
    const family = fam().threeKids;
    const { box } = boxFor(family);
    const before = await svc.finance.getFamily(family, year());
    const cashBefore = await cashBalance(box.id);
    const p = await svc.finance.createPayment(payment(family, 25000));
    const paid = await svc.finance.getFamily(family, year());
    expect(paid.summaries[0]?.paidMinor).toBe(
      (before.summaries[0]?.paidMinor ?? 0) + 25000,
    );
    expect(await cashBalance(box.id)).toBe((cashBefore ?? 0) + 25000);

    const rows = db.paymentAllocations.filter((a) => a.paymentId === p.id);
    await svc.finance.cancelPayment(p.id, { reason: "إدخال خاطئ" });

    const after = await svc.finance.getFamily(family, year());
    expect(after.summaries).toEqual(before.summaries);
    expect(after.children.map((c) => c.shares)).toEqual(
      before.children.map((c) => c.shares),
    );
    expect(await cashBalance(box.id)).toBe(cashBefore);
    const allocs = db.paymentAllocations.filter((a) => a.paymentId === p.id);
    expect(allocs).toHaveLength(rows.length * 2);
    for (const r of rows) expect(allocs).toContainEqual(r);
    expect(db.payments.find((x) => x.id === p.id)?.cancelReason).toBe(
      "إدخال خاطئ",
    );
  });

  it("rejects paying more than the family owes", async () => {
    as("accountant");
    const err = await rejection(
      svc.finance.createPayment(payment(fam().paid, 100)),
    );
    expect(err.code).toBe("validation");
    expect(err.message).toBe(PAYMENT_EXCEEDS_BALANCE);
  });

  it("branch manager cannot record payments", async () => {
    as("branchManager");
    await expectCode(
      svc.finance.createPayment(payment(fam().threeKids, 100)),
      "forbidden",
    );
  });
});

describe("discounts", () => {
  const discount = (chargeId: Id, amountMinor: number) => ({
    chargeId,
    kind: "manual" as const,
    inputMode: "amount" as const,
    amountMinor,
    percent: null,
    presetId: null,
    reason: "خصم استثنائي",
  });

  it("a discount lowers the family remaining and is audited", async () => {
    as("accountant");
    const family = fam().threeKids;
    const c = yearCharges(family)[0];
    if (!c) throw new Error("no charge");
    const before = summary(family).remainingMinor;
    await svc.finance.addDiscount(discount(c.id, 100));
    expect(summary(family).remainingMinor).toBe(before - 100);
    expect(db.auditLogs.at(-1)?.action).toBe("charge.adjust");
  });

  it("a percent discount rounds half-up on the charge amount", async () => {
    as("accountant");
    const c = yearCharges(fam().threeKids)[0];
    if (!c) throw new Error("no charge");
    const row = await svc.finance.addDiscount({
      ...discount(c.id, 0),
      inputMode: "percent",
      amountMinor: null,
      percent: 12.5,
    });
    expect(row.amountMinor).toBe(-percentOf(c.amountMinor, 12.5));
    expect(row.percent).toBe(12.5);
  });

  it("a user outside discountGrantRoles cannot grant a discount, even through the service", async () => {
    await svc.financeSettings.updatePolicy({
      ...db.school.financePolicy,
      discountGrantRoles: ["owner"],
    });
    as("accountant");
    const family = fam().threeKids;
    const c = yearCharges(family)[0];
    if (!c) throw new Error("no charge");
    const before = db.chargeAdjustments.length;
    await expectCode(svc.finance.addDiscount(discount(c.id, 100)), "forbidden");
    expect(db.chargeAdjustments).toHaveLength(before);
    expect(
      (await svc.finance.getFamily(family, year())).can.grantDiscount,
    ).toBe(false);

    const student = c.studentId;
    const enrollmentId = c.enrollmentId;
    if (!student || !enrollmentId) throw new Error("no student charge");
    await expectCode(
      svc.finance.setStudentFees({
        studentId: student,
        enrollmentId,
        items: yearCharges(family)
          .filter((x) => x.studentId === student && x.feeItemId !== null)
          .map((x) => ({
            feeItemId: x.feeItemId ?? "",
            amountMinor: x.amountMinor,
          })),
        discounts: [
          {
            feeItemId: c.feeItemId ?? "",
            kind: "manual",
            inputMode: "amount",
            amountMinor: 100,
            percent: null,
            presetId: null,
            reason: "خصم من نموذج الرسوم",
          },
        ],
        schedule: "keep",
        scheduleLines: null,
      }),
      "forbidden",
    );
    expect(db.chargeAdjustments).toHaveLength(before);

    as("owner");
    await svc.finance.addDiscount(discount(c.id, 100));
    expect(db.chargeAdjustments).toHaveLength(before + 1);
  });

  it("refuses a discount that leaves the family's paid above its net", async () => {
    as("accountant");
    const c = yearCharges(fam().paid)[0];
    if (!c) throw new Error("no charge");
    const err = await rejection(svc.finance.addDiscount(discount(c.id, 100)));
    expect(err.code).toBe("validation");
    expect(err.message).toBe(ADJUSTMENT_EXCEEDS_FAMILY_PAID);
  });

  it("moves what a discounted covered charge holds to the siblings: reversals, new rows, one audit", async () => {
    as("accountant");
    const family = fam().threeKids;
    const c = coveredChargeWithRoom(family, 500);
    const original = db.paymentAllocations.filter((a) => a.chargeId === c.id);
    const familyPaid = summary(family).paidMinor;
    const rows = db.paymentAllocations.length;
    const audits = db.auditLogs.length;

    await svc.finance.addDiscount(discount(c.id, 500));

    // Nothing edited or deleted.
    for (const a of original) expect(db.paymentAllocations).toContainEqual(a);
    expect(paidOn(c.id)).toBeLessThanOrEqual(netOf(c));
    expect(summary(family).paidMinor).toBe(familyPaid);
    const added = db.paymentAllocations.slice(rows);
    const reversals = added.filter((a) => a.reversesAllocationId !== null);
    expect(reversals.length).toBeGreaterThan(0);
    expect(added.reduce((s, a) => s + a.amountMinor, 0)).toBe(0);
    const reallocations = db.auditLogs
      .slice(audits)
      .filter((a) => a.action === "finance.reallocate");
    expect(reallocations).toHaveLength(1);
    expect(reallocations[0]?.reason).toBe(REALLOCATION_REASON);
  });

  it("re-allocation is deterministic: the same change twice gives the same rows", async () => {
    const run = async () => {
      reset();
      as("accountant");
      const c = coveredChargeWithRoom(fam().threeKids, 500);
      const rows = db.paymentAllocations.length;
      await svc.finance.addDiscount(discount(c.id, 500));
      const ids = new Map(db.paymentAllocations.map((a, i) => [a.id, i]));
      return db.paymentAllocations.slice(rows).map((a) => ({
        paymentId: a.paymentId,
        chargeId: a.chargeId,
        amountMinor: a.amountMinor,
        reverses:
          a.reversesAllocationId === null
            ? null
            : ids.get(a.reversesAllocationId),
      }));
    };
    const first = await run();
    const second = await run();
    expect(first.length).toBeGreaterThan(0);
    expect(second).toEqual(first);
  });

  it("branch manager cannot discount or cancel charges", async () => {
    as("branchManager");
    const c = yearCharges(fam().threeKids)[0];
    if (!c) throw new Error("no charge");
    await expectCode(svc.finance.addDiscount(discount(c.id, 100)), "forbidden");
    await expectCode(
      svc.finance.cancelCharge(c.id, { reason: "إلغاء" }),
      "forbidden",
    );
  });
});

describe("cancelling a charge", () => {
  it("moves its paid money to the siblings' charges", async () => {
    as("accountant");
    const family = fam().threeKids;
    const c = coveredChargeWithRoom(family, 1);
    const held = paidOn(c.id);
    if (summary(family).remainingMinor - 0 < held)
      throw new Error("not enough room in the family");
    const familyPaid = summary(family).paidMinor;
    const cancelled = await svc.finance.cancelCharge(c.id, {
      reason: "بند أضيف بالخطأ",
    });
    expect(cancelled.lifecycle).toBe("cancelled");
    expect(paidOn(c.id)).toBe(0);
    expect(summary(family).paidMinor).toBe(familyPaid);
    const actions = db.auditLogs.slice(-2).map((a) => a.action);
    expect(actions).toEqual(["finance.reallocate", "charge.cancel"]);
  });

  it("refuses when the family's paid would exceed its net", async () => {
    as("accountant");
    const c = yearCharges(fam().paid)[0];
    if (!c) throw new Error("no charge");
    const err = await rejection(
      svc.finance.cancelCharge(c.id, { reason: "إلغاء تجريبي" }),
    );
    expect(err.code).toBe("conflict");
    expect(err.message).toBe(CANCEL_EXCEEDS_FAMILY_PAID);
    expect(chargeOf(c.id).lifecycle).toBe("active");
  });
});

describe("family credit (refundPolicy = family_credit)", () => {
  it("keeps the excess as credit and consumes it on a new charge with explicit allocations", async () => {
    db.school.financePolicy.refundPolicy = "family_credit";
    as("accountant");
    const family = fam().paid;
    const c = yearCharges(family)[0];
    if (!c) throw new Error("no charge");
    await svc.finance.addDiscount({
      chargeId: c.id,
      kind: "manual",
      inputMode: "amount",
      amountMinor: 1000,
      percent: null,
      presetId: null,
      reason: "خصم بعد السداد",
    });
    expect(summary(family).creditMinor).toBe(1000);

    const { branchId } = boxFor(family);
    const rows = db.paymentAllocations.length;
    const opening = await svc.finance.addOpeningBalance({
      familyAccountId: family,
      branchId,
      amountMinor: 600,
      description: "رسوم سابقة غير مسجلة",
    });
    expect(paidOn(opening.id)).toBe(600);
    expect(summary(family).creditMinor).toBe(400);
    expect(
      db.paymentAllocations
        .slice(rows)
        .every((a) => a.chargeId === opening.id && a.amountMinor > 0),
    ).toBe(true);
    const audit = db.auditLogs.find(
      (a) => a.action === "finance.credit_applied",
    );
    expect(audit?.reason).toBe(CREDIT_REASON);
  });
});

describe("opening balance", () => {
  it("is refused when the policy does not allow it", async () => {
    db.school.financePolicy.allowOpeningBalance = false;
    as("accountant");
    const family = fam().threeKids;
    const before = db.charges.length;
    await expectCode(
      svc.finance.addOpeningBalance({
        familyAccountId: family,
        branchId: boxFor(family).branchId,
        amountMinor: 5000,
        description: "رصيد سابق",
      }),
      "forbidden",
    );
    expect(db.charges).toHaveLength(before);
  });
});

describe("schedule", () => {
  it("refuses lines above the year's net and computes overdue cumulatively", async () => {
    as("accountant");
    const family = fam().noSchedule;
    const s = summary(family);
    const base = {
      familyAccountId: family,
      academicYearId: year(),
      currency: s.currency,
    };
    await expectCode(
      svc.finance.saveSchedule({
        ...base,
        lines: [
          {
            dueDate: "2026-09-01",
            amountMinor: s.netMinor + 1,
            label: "الدفعة 1",
          },
        ],
      }),
      "validation",
    );
    await svc.finance.saveSchedule({
      ...base,
      lines: [
        { dueDate: "2026-09-01", amountMinor: s.netMinor, label: "الدفعة 1" },
      ],
    });
    const after = summary(family);
    expect(after.hasSchedule).toBe(true);
    expect(after.overdueMinor).toBe(Math.max(0, s.netMinor - s.paidMinor));
    expect(db.auditLogs.at(-1)?.action).toBe("family.schedule");
  });
});

describe("payer change", () => {
  /** A student with unpaid charges and a second, non-payer guardian. */
  const candidate = () => {
    for (const link of db.studentGuardians.filter((l) => !l.isPayer)) {
      if (unpaidChargesOf(db, link.studentId).length > 0) return link;
    }
    throw new Error("no candidate");
  };

  it("setPayer refuses while there are unpaid charges", async () => {
    const link = candidate();
    await expectCode(
      svc.students.setPayer(link.studentId, link.guardianId),
      "conflict",
    );
  });

  it("changePayer moves the unpaid part to the new family with a reason and audit", async () => {
    const link = candidate();
    const unpaid = unpaidChargesOf(db, link.studentId);
    const moving = unpaid.reduce((s, u) => s + u.remaining, 0);
    const oldFamily = unpaid[0]?.charge.familyAccountId ?? "";
    const oldRemaining = summary(oldFamily).remainingMinor;

    await svc.finance.changePayer(link.studentId, {
      guardianId: link.guardianId,
      reason: "انفصال الوالدين",
    });

    expect(summary(oldFamily).remainingMinor).toBe(oldRemaining - moving);
    const newFamily = db.familyAccounts.find(
      (f) => f.guardianId === link.guardianId,
    );
    if (!newFamily) throw new Error("no new family");
    const moved = db.charges.filter(
      (c) =>
        c.familyAccountId === newFamily.id && c.studentId === link.studentId,
    );
    expect(moved.reduce((s, c) => s + c.amountMinor, 0)).toBe(moving);
    expect(moved.every((c) => c.description.endsWith("(منقول)"))).toBe(true);
    expect(
      db.studentGuardians.find(
        (l) => l.studentId === link.studentId && l.isPayer,
      )?.guardianId,
    ).toBe(link.guardianId);
    const audit = db.auditLogs.at(-1);
    expect(audit?.action).toBe("student.payer_change");
    expect(audit?.reason).toBe("انفصال الوالدين");
  });
});

describe("price list", () => {
  it("applies the price list to students with no fees, after a preview", async () => {
    as("accountant");
    const rows = await svc.finance.previewPriceListApply({
      branchId: null,
      academicYearId: year(),
    });
    const target = rows.find(
      (r) => r.items.length > 0 && r.blockedReason === null,
    );
    if (!target) throw new Error("no student without fees in the seed");
    const charges = db.charges.length;
    const audits = db.auditLogs.length;
    const res = await svc.finance.applyPriceList({
      academicYearId: year(),
      studentIds: [target.studentId],
    });
    expect(res.applied).toBe(1);
    const added = db.charges.slice(charges);
    expect(added.every((c) => c.studentId === target.studentId)).toBe(true);
    expect(added.reduce((s, c) => s + c.amountMinor, 0)).toBe(
      target.items.reduce((s, i) => s + i.amountMinor, 0),
    );
    expect(
      db.auditLogs.slice(audits).filter((a) => a.action === "price_list.apply"),
    ).toHaveLength(1);
    const again = await svc.finance.previewPriceListApply({
      branchId: null,
      academicYearId: year(),
    });
    expect(again.some((r) => r.studentId === target.studentId)).toBe(false);
  });
});

describe("fees draft", () => {
  it("suggests the sibling discount for a younger child, none for the eldest", async () => {
    const kids = childrenOfFamily(db, must(fam().threeKids));
    const drafts = await Promise.all(
      kids.map((k) => svc.finance.getStudentFeesDraft(k, year())),
    );
    const eldest = drafts.find((d) => d.siblingOrder === 1);
    const third = drafts.find((d) => d.siblingOrder === 3);
    expect(eldest?.suggestedPresetIds).toEqual([]);
    const preset = db.discountPresets.find(
      (p) => p.id === third?.suggestedPresetIds[0],
    );
    expect(preset?.siblingOrderAtLeast).toBe(3);
  });
});

describe("sibling order policy and discount alerts (DEC-027)", () => {
  /** A new child of the family, enrolled today in a sibling's section. */
  const addChild = (familyId: Id, birthDate: string) => {
    const kid = childrenOfFamily(db, must(familyId))[0];
    const st = db.students.find((s) => s.id === kid);
    const enr = db.enrollments.find(
      (e) =>
        e.studentId === kid &&
        e.academicYearId === year() &&
        e.status === "active",
    );
    const link = db.studentGuardians.find(
      (l) => l.studentId === kid && l.isPayer,
    );
    if (!st || !enr || !link) throw new Error("seed: no sibling to copy");
    const id = crypto.randomUUID();
    db.students.push({ ...st, id, studentNumber: "S-99999", birthDate });
    db.enrollments.push({
      ...enr,
      id: crypto.randomUUID(),
      studentId: id,
      startDate: SEED_TODAY,
    });
    db.studentGuardians.push({
      ...link,
      id: crypto.randomUUID(),
      studentId: id,
    });
    return id;
  };
  /** Gives the new child its tuition (no discount) through the service. */
  const chargeTuition = async (studentId: Id) => {
    const draft = await svc.finance.getStudentFeesDraft(studentId, year());
    const tuition = draft.items.find((i) => i.kind === "tuition");
    if (!tuition) throw new Error("no tuition item");
    await svc.finance.setStudentFees({
      studentId,
      enrollmentId: draft.enrollmentId ?? "",
      items: [{ feeItemId: tuition.feeItemId, amountMinor: 1000000 }],
      discounts: [],
      schedule: "keep",
      scheduleLines: null,
    });
  };

  it("the seed families have no alert under the default (enrollment) order", async () => {
    expect(db.school.financePolicy.siblingOrderBy).toBe("enrollment");
    const detail = await svc.finance.getFamily(fam().threeKids, year());
    expect(detail.discountAlerts).toEqual([]);
  });

  it("enrollment order: the child enrolled fourth is the fourth, even the eldest", async () => {
    const eldest = addChild(fam().threeKids, "2008-01-01");
    const draft = await svc.finance.getStudentFeesDraft(eldest, year());
    expect(draft.siblingOrder).toBe(4);
    expect(draft.siblingOrderBy).toBe("enrollment");
    expect(draft.suggestedPresetIds).toHaveLength(1);
    expect(draft.otherAlerts).toEqual([]);
  });

  it("age order: an elder child enrolled fourth shows the alert on a younger one; dismissing it does not repeat", async () => {
    db.school.financePolicy.siblingOrderBy = "age";
    const kids = childrenOfFamily(db, must(fam().threeKids));
    // Under enrollment the seed gave no sibling preset to the first child.
    const first = kids.find(
      (k) =>
        !db.chargeAdjustments.some(
          (a) =>
            a.presetId !== null &&
            db.charges.some((c) => c.id === a.chargeId && c.studentId === k),
        ),
    );
    if (!first) throw new Error("seed: no child without a sibling discount");
    // Make it the eldest of the three, then enroll an even older one.
    const st = db.students.find((s) => s.id === first);
    if (!st) throw new Error("no student");
    st.birthDate = "2009-01-01";
    const elder = addChild(fam().threeKids, "2008-01-01");

    const draft = await svc.finance.getStudentFeesDraft(elder, year());
    expect(draft.siblingOrder).toBe(1);
    expect(draft.suggestedPresetIds).toEqual([]);
    expect(draft.otherAlerts.map((a) => [a.studentId, a.order])).toEqual([
      [first, 2],
    ]);
    await chargeTuition(elder);

    const detail = await svc.finance.getFamily(fam().threeKids, year());
    const alert = detail.discountAlerts[0];
    expect(detail.discountAlerts).toHaveLength(1);
    expect(alert?.studentId).toBe(first);
    if (!alert) return;

    const input = {
      familyAccountId: fam().threeKids,
      academicYearId: year(),
      studentId: alert.studentId,
      presetId: alert.presetId,
    };
    const audits = db.auditLogs.length;
    await svc.finance.dismissSuggestedDiscount(input);
    expect(
      db.auditLogs
        .slice(audits)
        .filter((a) => a.action === "discount_suggestion.dismiss"),
    ).toHaveLength(1);
    expect(
      (await svc.finance.getFamily(fam().threeKids, year())).discountAlerts,
    ).toEqual([]);
    expect(
      (await svc.finance.getStudentFeesDraft(elder, year())).otherAlerts,
    ).toEqual([]);
    await expectCode(svc.finance.dismissSuggestedDiscount(input), "conflict");
  });

  it("applies an alert's preset on the child's tuition, with the discount rights", async () => {
    db.school.financePolicy.siblingOrderBy = "age";
    const kids = childrenOfFamily(db, must(fam().threeKids));
    const first = kids.find(
      (k) =>
        !db.chargeAdjustments.some(
          (a) =>
            a.presetId !== null &&
            db.charges.some((c) => c.id === a.chargeId && c.studentId === k),
        ),
    );
    const st = db.students.find((s) => s.id === first);
    if (!first || !st) throw new Error("seed: no child without a discount");
    st.birthDate = "2009-01-01";
    await chargeTuition(addChild(fam().threeKids, "2008-01-01"));
    const [alert] = (await svc.finance.getFamily(fam().threeKids, year()))
      .discountAlerts;
    if (!alert) throw new Error("no alert");
    const input = {
      familyAccountId: fam().threeKids,
      academicYearId: year(),
      studentId: alert.studentId,
      presetId: alert.presetId,
    };

    as("teacher");
    await expectCode(svc.finance.applySuggestedDiscount(input), "forbidden");
    as("owner");
    const row = await svc.finance.applySuggestedDiscount(input);
    expect(row.presetId).toBe(alert.presetId);
    expect(row.reason).toContain("الابن الثاني بين إخوته (حسب العمر)");
    const charge = db.charges.find((c) => c.id === row.chargeId);
    expect(charge?.studentId).toBe(first);
    expect(db.feeItems.find((f) => f.id === charge?.feeItemId)?.kind).toBe(
      "tuition",
    );
    expect(
      (await svc.finance.getFamily(fam().threeKids, year())).discountAlerts,
    ).toEqual([]);
  });
});

describe("collection list: search, counts, old guardian links (DEC-028)", () => {
  const list = (search: string, filter?: "overdue" | "remaining" | "paid") =>
    svc.finance.listFamilies({
      branchId: null,
      academicYearId: year(),
      search,
      filter,
      page: 1,
      pageSize: 100,
    });

  it("finds the payer's family through another guardian (the mother)", async () => {
    const motherLink = db.studentGuardians.find(
      (l) => l.relation === "mother" && !l.isPayer,
    );
    const mother = db.guardians.find((g) => g.id === motherLink?.guardianId);
    const payer = db.guardians.find(
      (g) => g.id === payerGuardianId(db, motherLink?.studentId ?? ""),
    );
    if (!mother || !payer) throw new Error("seed: no non-payer mother");
    const res = await list(mother.fullName);
    const row = res.items.find((r) => r.guardianId === payer.id);
    expect(row?.matchedVia).toBe(`الأم: ${mother.fullName}`);
    expect(row?.children.length).toBeGreaterThan(0);
  });

  it("finds a family by a child's student number", async () => {
    const kid = childrenOfFamily(db, must(fam().threeKids))[0];
    const st = db.students.find((s) => s.id === kid);
    const res = await list(st?.studentNumber ?? "-");
    expect(res.items.map((r) => r.familyAccountId)).toContain(fam().threeKids);
  });

  it("counts each status button like the list shows it", async () => {
    const counts = await svc.finance.countFamilies({
      branchId: null,
      academicYearId: year(),
      search: "",
    });
    expect(counts.all).toBe((await list("")).total);
    expect(counts.overdue).toBe((await list("", "overdue")).total);
    expect(counts.remaining).toBe((await list("", "remaining")).total);
    expect(counts.paid).toBe((await list("", "paid")).total);
    expect(counts.overdue).toBeGreaterThan(0);
  });

  it("leads a guardian to the payer's account", async () => {
    const family = must(fam().threeKids);
    expect(await svc.finance.familyOfGuardian(family.guardianId)).toEqual([
      expect.objectContaining({ familyAccountId: family.id }),
    ]);
    const motherLink = db.studentGuardians.find(
      (l) => l.relation === "mother" && !l.isPayer,
    );
    const res = await svc.finance.familyOfGuardian(
      motherLink?.guardianId ?? "",
    );
    expect(res.length).toBeGreaterThan(0);
  });
});
