/**
 * Expenses and the cash day closing (DEC-030), through the mock services so
 * the permissions are the ones the server will enforce.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { CreatePaymentInput, Id, IsoDate } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { resetDb } from "@/mocks/db";
import { SEED_NOW, SEED_TODAY, type Seed } from "@/mocks/seed";
import type { MockDb } from "@/mocks/types";
import { addDays, formatDateAr } from "@/shared/dates";
import { LOCKED_DAY_MESSAGE, TODAY_CLOSED_MESSAGE } from "@/shared/cashDay";
import { createMockServices } from ".";

let seed: Seed;
let db: MockDb;
let actor: Id | null;
const svc = createMockServices({
  getDb: () => db,
  getActorId: () => actor,
  minDelay: 0,
  maxDelay: 0,
  now: () => new Date(SEED_NOW),
});

const as = (who: keyof Seed["users"]) => {
  actor = seed.users[who];
};
const LAST_SEEDED = addDays(SEED_TODAY, -1);

beforeEach(() => {
  seed = resetDb("all");
  db = seed.db;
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

const ryd = () => seed.scenarios.branches.riyadh;
const box = () => {
  const b = db.cashboxes.find((c) => c.branchId === ryd());
  if (!b) throw new Error("no cashbox");
  return b;
};
const category = (name: string) => {
  const c = db.expenseCategories.find((x) => x.name === name);
  if (!c) throw new Error(`no category ${name}`);
  return c.id;
};
const expense = (
  over: Partial<Parameters<typeof svc.cash.createExpense>[0]> = {},
) =>
  svc.cash.createExpense({
    cashboxId: box().id,
    categoryId: category("فواتير وخدمات"),
    amountMinor: 35_000,
    description: "فاتورة الكهرباء",
    date: SEED_TODAY,
    ...over,
  });
const day = (date?: IsoDate) => svc.cash.getDay({ cashboxId: box().id, date });

/** Closes the seed's open day so today can be closed. */
const closeLastSeeded = async () => {
  const d = await day(LAST_SEEDED);
  return svc.cash.closeDay({
    cashboxId: box().id,
    date: LAST_SEEDED,
    countedMinor: d.summary.expectedMinor,
  });
};

const cashPayment = (
  over: Partial<CreatePaymentInput> = {},
): CreatePaymentInput => {
  const familyAccountId = seed.scenarios.families.threeKids;
  return {
    idempotencyKey: crypto.randomUUID(),
    familyAccountId,
    cashboxId: box().id,
    currency: box().currency,
    receivedOn: SEED_TODAY,
    notes: null,
    approve: true,
    lines: [
      {
        method: "cash",
        currency: box().currency,
        amountMinor: 10_000,
        reference: null,
        attachmentId: null,
      },
    ],
    ...over,
  };
};

describe("the seed", () => {
  it("has closed days in every branch, a reopened one, and the last day open", async () => {
    for (const b of db.cashboxes) {
      const live = db.cashDayClosings.filter(
        (c) => c.cashboxId === b.id && c.reopenedAt === null,
      );
      expect(live.length).toBeGreaterThanOrEqual(2);
    }
    expect(
      db.cashDayClosings.some((c) => c.reopenedAt !== null && c.reopenReason),
    ).toBe(true);
    // The drawer never goes below zero, so no count is a fake surplus.
    expect(db.cashDayClosings.filter((c) => c.expectedMinor < 0)).toEqual([]);
    expect(
      db.cashDayClosings.some((c) => c.differenceMinor < 0 && c.notes),
    ).toBe(true);
    const today = await day();
    expect(today.pendingDays).toEqual([LAST_SEEDED]);
    expect(db.expenseCategories.map((c) => c.name)).toEqual(
      expect.arrayContaining([
        "فواتير وخدمات",
        "إيجار",
        "مواد تموينية",
        "صيانة",
        "قرطاسية",
        "رواتب",
      ]),
    );
  });
});

describe("expenses", () => {
  it("a cash expense lowers the expected cash; a transfer does not", async () => {
    const before = (await day()).summary.expectedMinor;
    await expense();
    expect((await day()).summary.expectedMinor).toBe(before - 35_000);
    await expense({ method: "bank_transfer", amountMinor: 90_000 });
    const after = await day();
    expect(after.summary.expectedMinor).toBe(before - 35_000);
    expect(after.summary.nonCash).toContainEqual(
      expect.objectContaining({ method: "bank_transfer", outMinor: 90_000 }),
    );
  });

  it("needs a description of 3 letters or more", async () => {
    const err = await rejection(expense({ description: "ك " }));
    expect(err.message).toBe("اكتب وصفاً من 3 أحرف فأكثر");
  });

  it("is edited and cancelled by who recorded it while the day is open", async () => {
    const e = await expense();
    const edited = await svc.cash.updateExpense(e.id, {
      categoryId: e.categoryId,
      amountMinor: 30_000,
      description: e.description,
      method: "cash",
      date: e.date,
    });
    expect(edited.amountMinor).toBe(30_000);
    const cancelled = await svc.cash.cancelExpense(e.id, { reason: "سُجّل خطأ" });
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.cancelledOn).toBe(SEED_TODAY);
  });

  it("an edit reverses the live movement and writes a new one; the day shows one line and the same figures", async () => {
    const e = await expense({ amountMinor: 40_000 });
    const before = (await day()).summary.expectedMinor;
    await svc.cash.updateExpense(e.id, {
      categoryId: e.categoryId,
      amountMinor: 25_000,
      description: e.description,
      method: "cash",
      date: e.date,
    });
    const rows = db.cashMovements.filter((m) => m.sourceId === e.id);
    // Append-only: the original stays, a reversal points at it, a new one follows.
    expect(rows.map((m) => [m.kind, m.direction, m.amountMinor])).toEqual([
      ["expense", "out", 40_000],
      ["expense_reversal", "in", 40_000],
      ["expense", "out", 25_000],
    ]);
    expect(rows[1]?.reversesMovementId).toBe(rows[0]?.id);
    expect((await day()).summary.expectedMinor).toBe(before + 15_000);
    const listed = (await day()).entries.filter((x) => x.expense?.id === e.id);
    expect(listed).toHaveLength(1);
    expect(Math.abs(listed[0]?.amountMinor ?? 0)).toBe(25_000);
    // A second edit reverses the latest live movement, not the first one.
    await svc.cash.updateExpense(e.id, {
      categoryId: e.categoryId,
      amountMinor: 10_000,
      description: e.description,
      method: "cash",
      date: e.date,
    });
    const again = db.cashMovements.filter((m) => m.sourceId === e.id);
    expect(again.at(-2)?.reversesMovementId).toBe(rows[2]?.id);
    expect((await day()).summary.expectedMinor).toBe(before + 30_000);
    // Cancelling then reverses only the live movement.
    await svc.cash.cancelExpense(e.id, { reason: "خطأ" });
    expect((await day()).summary.expectedMinor).toBe(before + 40_000);
  });

  it("someone else's expense is not edited by المسؤول المالي", async () => {
    as("accountant");
    const e = await expense();
    as("financeAffairs");
    const err = await rejection(
      svc.cash.cancelExpense(e.id, { reason: "ليس لي" }),
    );
    expect(err.code).toBe("forbidden");
  });

  it("after closing: no edit; the accountant cancels it with a reversal on today", async () => {
    const closedDay = LAST_SEEDED;
    const e = await expense({ date: closedDay });
    const frozen = (await closeLastSeeded()).summary;

    const edit = await rejection(
      svc.cash.updateExpense(e.id, {
        categoryId: e.categoryId,
        amountMinor: 1_000,
        description: e.description,
        method: "cash",
        date: closedDay,
      }),
    );
    expect(edit.code).toBe("conflict");
    expect(
      (await rejection(svc.cash.cancelExpense(e.id, { reason: "خطأ" }))).code,
    ).toBe("forbidden");

    as("accountant");
    const before = (await day()).summary.expectedMinor;
    const cancelled = await svc.cash.cancelExpense(e.id, {
      reason: "فاتورة مكررة",
    });
    expect(cancelled.cancelledOn).toBe(SEED_TODAY);
    expect((await day()).summary.expectedMinor).toBe(before + 35_000);
    // The closed day never changes.
    expect((await day(closedDay)).summary).toEqual(frozen);
    expect(
      db.auditLogs.some(
        (a) =>
          a.action === "expense.cancel_after_closing" &&
          a.reason === "فاتورة مكررة",
      ),
    ).toBe(true);
  });
});

describe("categories", () => {
  it("only the owner and the accountant add or switch them off", async () => {
    expect((await svc.cash.listExpenseCategories()).canManage).toBe(false);
    expect(
      (await rejection(svc.cash.createExpenseCategory({ name: "نقل" }))).code,
    ).toBe("forbidden");
    as("accountant");
    const c = await svc.cash.createExpenseCategory({ name: "نقل" });
    expect(
      (await rejection(svc.cash.createExpenseCategory({ name: " نقل " }))).code,
    ).toBe("conflict");
    await svc.cash.deleteExpenseCategory(c.id);
    expect(db.expenseCategories.some((x) => x.id === c.id)).toBe(false);
  });

  it("a used one is switched off, never deleted, and no longer offered", async () => {
    as("accountant");
    const used = category("صيانة");
    expect((await rejection(svc.cash.deleteExpenseCategory(used))).code).toBe(
      "conflict",
    );
    await svc.cash.setExpenseCategoryActive(used, false);
    const err = await rejection(expense({ categoryId: used }));
    expect(err.message).toBe("هذا التصنيف معطَّل؛ اختر تصنيفاً آخر");
  });
});

describe("closing the day", () => {
  it("in order: an earlier day with cash first", async () => {
    await expense();
    const err = await rejection(
      svc.cash.closeDay({
        cashboxId: box().id,
        date: SEED_TODAY,
        countedMinor: 0,
      }),
    );
    expect(err.message).toBe(`أقفل يوم ${formatDateAr(LAST_SEEDED)} أولاً`);
    expect((await day()).closeBlocker).toBe(err.message);
  });

  it("without a difference, then carries counted − handed over to the next day", async () => {
    await closeLastSeeded();
    await expense();
    const d = await day();
    const closing = await svc.cash.closeDay({
      cashboxId: box().id,
      date: SEED_TODAY,
      countedMinor: d.summary.expectedMinor,
      handedOverMinor: 10_000,
    });
    expect(closing.differenceMinor).toBe(0);
    expect(closing.carriedMinor).toBe(d.summary.expectedMinor - 10_000);
    expect(closing.summary.expenses.byCategory[0]?.name).toBe("فواتير وخدمات");
    expect((await day()).closing?.closedByName).toBe("سارة عبد الرحيم");
  });

  it("with a difference: a note is required, the shortage is kept", async () => {
    await closeLastSeeded();
    const d = await day();
    const input = {
      cashboxId: box().id,
      date: SEED_TODAY,
      countedMinor: d.summary.expectedMinor - 5_000,
    };
    expect((await rejection(svc.cash.closeDay(input))).message).toBe(
      "اكتب ملاحظة تشرح الفرق",
    );
    const c = await svc.cash.closeDay({ ...input, notes: "عجز 50" });
    expect(c.differenceMinor).toBe(-5_000);
  });

  it("is not for whom cannot close (branch manager)", async () => {
    as("branchManager");
    const err = await rejection(
      svc.cash.closeDay({
        cashboxId: box().id,
        date: LAST_SEEDED,
        countedMinor: 0,
      }),
    );
    expect(err.code).toBe("forbidden");
  });
});

describe("a closed day takes no cash", () => {
  it("refuses a cash receipt dated on it, and says to use today", async () => {
    as("owner"); // may backdate
    const closed = db.cashDayClosings.find(
      (c) => c.cashboxId === box().id && c.reopenedAt === null,
    );
    const err = await rejection(
      svc.finance.createPayment(cashPayment({ receivedOn: closed?.date })),
    );
    expect(err.message).toBe(LOCKED_DAY_MESSAGE);
    // A transfer is not cash: it may still be dated on that day.
    const ok = await svc.finance.createPayment(
      cashPayment({
        receivedOn: closed?.date,
        lines: [
          {
            method: "bank_transfer",
            currency: box().currency,
            amountMinor: 10_000,
            reference: null,
            attachmentId: null,
          },
        ],
      }),
    );
    expect(ok.status).toBe("approved");
  });

  it("refuses an expense on a closed day, and everything in cash once today is closed", async () => {
    await closeLastSeeded();
    expect((await rejection(expense({ date: LAST_SEEDED }))).message).toBe(
      LOCKED_DAY_MESSAGE,
    );
    const d = await day();
    await svc.cash.closeDay({
      cashboxId: box().id,
      date: SEED_TODAY,
      countedMinor: d.summary.expectedMinor,
    });
    expect(
      (await rejection(svc.finance.createPayment(cashPayment()))).message,
    ).toBe(TODAY_CLOSED_MESSAGE);
    expect((await rejection(expense())).message).toBe(TODAY_CLOSED_MESSAGE);
  });

  it("cancelling an old cash receipt gives the cash back today, not on its day", async () => {
    as("accountant");
    const old = db.payments.find(
      (p) =>
        p.status === "approved" &&
        p.cashboxId === box().id &&
        p.receivedOn < LAST_SEEDED &&
        db.paymentLines.some(
          (l) => l.paymentId === p.id && l.method === "cash",
        ),
    );
    if (!old) throw new Error("no old cash receipt");
    const frozen = db.cashDayClosings.find(
      (c) =>
        c.cashboxId === box().id &&
        c.date === old.receivedOn &&
        c.reopenedAt === null,
    )?.summary;
    expect(frozen).toBeDefined();
    await svc.finance.cancelPayment(old.id, { reason: "إيصال مكرر" }, crypto.randomUUID());
    const back = db.cashMovements.filter(
      (m) => m.sourceId === old.id && m.kind === "payment_reversal",
    );
    expect(back.length).toBeGreaterThan(0);
    expect(back.every((m) => m.occurredOn === SEED_TODAY)).toBe(true);
    expect((await day()).summary.cancelledReceipts.count).toBe(1);
    expect((await day(old.receivedOn)).summary).toEqual(frozen);
  });
});

describe("reopening", () => {
  it("the last closed day only, with a reason, then cash is allowed again", async () => {
    const closing = await closeLastSeeded();
    const older = db.cashDayClosings.find(
      (c) =>
        c.cashboxId === box().id &&
        c.reopenedAt === null &&
        c.date < LAST_SEEDED,
    );
    if (!older) throw new Error("no older closing");
    expect(
      (await rejection(svc.cash.reopenDay(older.id, { reason: "مراجعة" })))
        .message,
    ).toBe("لا يُعاد فتح إلا آخر يوم مقفل");
    expect(
      (await rejection(svc.cash.reopenDay(closing.id, { reason: "" }))).message,
    ).toBe("اكتب سبب إعادة الفتح");

    const reopened = await svc.cash.reopenDay(closing.id, {
      reason: "نسيت مصروفاً",
    });
    expect(reopened.reopenedBy).toBe(seed.users.financeAffairs);
    expect(
      db.auditLogs.some(
        (a) => a.action === "cash.reopen" && a.reason === "نسيت مصروفاً",
      ),
    ).toBe(true);
    await expense({ date: LAST_SEEDED });
    expect((await day()).pendingDays).toEqual([LAST_SEEDED]);
    // Closed again: a new row; the reopened one stays as history.
    const again = await closeLastSeeded();
    expect(again.id).not.toBe(closing.id);
    const rows = (
      await svc.cash.listClosings({ cashboxId: box().id, pageSize: 5 })
    ).items;
    expect(rows.filter((r) => r.date === LAST_SEEDED)).toHaveLength(2);
  });
});

describe("cancelling the receipt of a closed day (payments:cancel_closed)", () => {
  const oldCashReceipt = () => {
    const p = db.payments.find(
      (x) =>
        x.status === "approved" &&
        x.cashboxId === box().id &&
        x.receivedOn < LAST_SEEDED &&
        db.paymentLines.some((l) => l.paymentId === x.id && l.method === "cash"),
    );
    if (!p) throw new Error("no old cash receipt");
    return p;
  };

  it("only the accountant and the owner hold the action", () => {
    const holders = db.roles
      .filter((r) =>
        db.permissions.some(
          (p) =>
            p.roleId === r.id &&
            p.resource === "payments" &&
            p.action === "cancel_closed",
        ),
      )
      .map((r) => r.key)
      .sort();
    expect(holders).toEqual(["accountant", "owner"]);
  });

  it("the collector cannot cancel a closed day's receipt; the accountant can", async () => {
    const old = oldCashReceipt();
    const view = await svc.finance.getReceipt(old.id);
    expect(view.dayClosed).toBe(true);
    expect(view.can.cancel).toBe(true);
    expect(view.can.cancelClosed).toBe(false);
    expect(
      (await rejection(svc.finance.cancelPayment(old.id, { reason: "خطأ" }, crypto.randomUUID())))
        .code,
    ).toBe("forbidden");
    expect(db.payments.find((p) => p.id === old.id)?.status).toBe("approved");

    as("accountant");
    const ok = await svc.finance.getReceipt(old.id);
    expect(ok.can.cancelClosed).toBe(true);
    await svc.finance.cancelPayment(old.id, { reason: "إيصال مكرر" }, crypto.randomUUID());
    expect(db.payments.find((p) => p.id === old.id)?.status).toBe("cancelled");
  });

  it("a receipt of the open day is still cancelled with payments:cancel alone", async () => {
    const p = await svc.finance.createPayment(cashPayment());
    expect((await svc.finance.getReceipt(p.id)).dayClosed).toBe(false);
    await svc.finance.cancelPayment(p.id, { reason: "خطأ في المبلغ" }, crypto.randomUUID());
    expect(db.payments.find((x) => x.id === p.id)?.status).toBe("cancelled");
  });

  it("once its own day is closed, the same receipt needs the stronger action", async () => {
    await closeLastSeeded();
    const p = await svc.finance.createPayment(cashPayment());
    const d = await day();
    await svc.cash.closeDay({
      cashboxId: box().id,
      date: SEED_TODAY,
      countedMinor: d.summary.expectedMinor,
    });
    expect((await svc.finance.getReceipt(p.id)).dayClosed).toBe(true);
    expect(
      (await rejection(svc.finance.cancelPayment(p.id, { reason: "خطأ" }, crypto.randomUUID())))
        .code,
    ).toBe("forbidden");
    as("owner");
    // Today is closed, so even the owner must reopen it before cash moves.
    expect(
      (await rejection(svc.finance.cancelPayment(p.id, { reason: "خطأ" }, crypto.randomUUID())))
        .message,
    ).toBe(TODAY_CLOSED_MESSAGE);
  });
});
