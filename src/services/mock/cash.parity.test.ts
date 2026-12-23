/**
 * Expenses and the cash day closing (DEC-030), on the mock and on the real
 * server: the figures, the order of the days, who may do what, and the form's
 * key. What only a database can show is in server/test/cash-server.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  AuditLog,
  CashDayClosing,
  CashMovement,
  CreateExpenseInput,
  CreatePaymentInput,
  Expense,
  ExpenseCategory,
  Id,
  IsoDate,
  Payment,
  UpdateExpenseInput,
} from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { SEED_TODAY } from "@/mocks/seed";
import { addDays, formatDateAr } from "@/shared/dates";
import { LOCKED_DAY_MESSAGE, TODAY_CLOSED_MESSAGE } from "@/shared/cashDay";
import { parityTargets, type Parity } from "@/test/parity";

const LAST_SEEDED = addDays(SEED_TODAY, -1);
const newKey = (): string => crypto.randomUUID();

const rejection = async (p: Promise<unknown>) => {
  const err: unknown = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  return err as AppError;
};

describe.each(parityTargets)("the cash day (%s)", (_kind, make) => {
  let h: Parity;
  const svc = () => h.services;
  const as = (who: Parameters<Parity["as"]>[0]) => h.as(who);
  beforeEach(async () => {
    h = await make();
    await as("financeAffairs");
  });
  afterEach(() => h.close());

  const ryd = () => h.seed.scenarios.branches.riyadh;
  const box = () => {
    const b = h.seed.db.cashboxes.find((c) => c.branchId === ryd());
    if (!b) throw new Error("no cashbox");
    return b;
  };
  const category = (name: string) => {
    const c = h.seed.db.expenseCategories.find((x) => x.name === name);
    if (!c) throw new Error(`no category ${name}`);
    return c.id;
  };
  const expense = (over: Partial<CreateExpenseInput> = {}, key = newKey()) =>
    svc().cash.createExpense(
      {
        cashboxId: box().id,
        categoryId: category("فواتير وخدمات"),
        amountMinor: 35_000,
        description: "فاتورة الكهرباء",
        date: SEED_TODAY,
        ...over,
      },
      key,
    );
  /** The same expense with some fields changed. */
  const edit = (e: Expense, over: Partial<UpdateExpenseInput>, key = newKey()) =>
    svc().cash.updateExpense(
      e.id,
      {
        categoryId: e.categoryId,
        amountMinor: e.amountMinor,
        description: e.description,
        method: e.method,
        date: e.date,
        ...over,
      },
      key,
    );
  const cancel = (id: Id, reason: string, key = newKey()) => svc().cash.cancelExpense(id, { reason }, key);
  const day = (date?: IsoDate) => svc().cash.getDay({ cashboxId: box().id, date });
  const close = (
    over: Partial<Parameters<Parity["services"]["cash"]["closeDay"]>[0]> & { countedMinor: number },
    key = newKey(),
  ) => svc().cash.closeDay({ cashboxId: box().id, date: SEED_TODAY, ...over }, key);
  const reopen = (id: Id, reason: string, key = newKey()) => svc().cash.reopenDay(id, { reason }, key);
  const closings = () => h.probe.rows<CashDayClosing>("cashDayClosings", { cashboxId: box().id });
  const movementsOf = (sourceId: Id) => h.probe.rows<CashMovement>("cashMovements", { sourceId });
  const statusOf = async (id: Id) => (await h.probe.rows<Payment>("payments", { id }))[0]?.status;
  const cancelReceipt = (id: Id, reason: string) => svc().finance.cancelPayment(id, { reason }, newKey());

  /** Closes the seed's open day so today can be closed. */
  const closeLastSeeded = async () =>
    close({ date: LAST_SEEDED, countedMinor: (await day(LAST_SEEDED)).summary.expectedMinor });

  const cashPayment = (over: Partial<CreatePaymentInput> = {}): CreatePaymentInput => ({
    idempotencyKey: newKey(),
    familyAccountId: h.seed.scenarios.families.threeKids,
    cashboxId: box().id,
    currency: box().currency,
    receivedOn: SEED_TODAY,
    notes: null,
    approve: true,
    lines: [{ method: "cash", currency: box().currency, amountMinor: 10_000, reference: null, attachmentId: null }],
    ...over,
  });

  describe("the seed", () => {
    it("has closed days in every branch, a reopened one, and the last day open", async () => {
      const all = await h.probe.rows<CashDayClosing>("cashDayClosings");
      for (const b of h.seed.db.cashboxes) {
        const live = all.filter(
          (c) => c.cashboxId === b.id && c.reopenedAt === null,
        );
        expect(live.length).toBeGreaterThanOrEqual(2);
      }
      expect(
        all.some((c) => c.reopenedAt !== null && c.reopenReason),
      ).toBe(true);
      // The drawer never goes below zero, so no count is a fake surplus.
      expect(all.filter((c) => c.expectedMinor < 0)).toEqual([]);
      expect(
        all.some((c) => c.differenceMinor < 0 && c.notes),
      ).toBe(true);
      const today = await day();
      expect(today.pendingDays).toEqual([LAST_SEEDED]);
      expect((await svc().cash.listExpenseCategories()).categories.map((c) => c.name)).toEqual(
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
      const edited = await edit(e, { amountMinor: 30_000 });
      expect(edited.amountMinor).toBe(30_000);
      const cancelled = await cancel(e.id, "سُجّل خطأ");
      expect(cancelled.status).toBe("cancelled");
      expect(cancelled.cancelledOn).toBe(SEED_TODAY);
    });

    it("an edit reverses the live movement and writes a new one; the day shows one line and the same figures", async () => {
      const e = await expense({ amountMinor: 40_000 });
      const before = (await day()).summary.expectedMinor;
      await edit(e, { amountMinor: 25_000 });
      const rows = await movementsOf(e.id);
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
      await edit(e, { amountMinor: 10_000 });
      const again = await movementsOf(e.id);
      expect(again.at(-2)?.reversesMovementId).toBe(rows[2]?.id);
      expect((await day()).summary.expectedMinor).toBe(before + 30_000);
      // Cancelling then reverses only the live movement.
      await cancel(e.id, "خطأ");
      expect((await day()).summary.expectedMinor).toBe(before + 40_000);
    });

    it("someone else's expense is not edited by المسؤول المالي", async () => {
      await as("accountant");
      const e = await expense();
      await as("financeAffairs");
      const err = await rejection(cancel(e.id, "ليس لي"));
      expect(err.code).toBe("forbidden");
    });

    it("after closing: no edit; the accountant cancels it with a reversal on today", async () => {
      const closedDay = LAST_SEEDED;
      const e = await expense({ date: closedDay });
      const frozen = (await closeLastSeeded()).summary;

      const refused = await rejection(
        edit(e, { amountMinor: 1_000 }),
      );
      expect(refused.code).toBe("conflict");
      expect(
        (await rejection(cancel(e.id, "خطأ"))).code,
      ).toBe("forbidden");

      await as("accountant");
      const before = (await day()).summary.expectedMinor;
      const cancelled = await cancel(e.id, "فاتورة مكررة");
      expect(cancelled.cancelledOn).toBe(SEED_TODAY);
      expect((await day()).summary.expectedMinor).toBe(before + 35_000);
      // The closed day never changes.
      expect((await day(closedDay)).summary).toEqual(frozen);
      expect(
        (await h.probe.rows<AuditLog>("auditLogs", { action: "expense.cancel_after_closing", reason: "فاتورة مكررة" })).length === 1,
      ).toBe(true);
    });
  });

  describe("categories", () => {
    it("only the owner and the accountant add or switch them off", async () => {
      expect((await svc().cash.listExpenseCategories()).canManage).toBe(false);
      expect(
        (await rejection(svc().cash.createExpenseCategory({ name: "نقل" }))).code,
      ).toBe("forbidden");
      await as("accountant");
      const c = await svc().cash.createExpenseCategory({ name: "نقل" });
      expect(
        (await rejection(svc().cash.createExpenseCategory({ name: " نقل " }))).code,
      ).toBe("conflict");
      await svc().cash.deleteExpenseCategory(c.id);
      expect(await h.probe.rows<ExpenseCategory>("expenseCategories", { id: c.id })).toEqual([]);
    });

    it("a used one is switched off, never deleted, and no longer offered", async () => {
      await as("accountant");
      const used = category("صيانة");
      const inUse = await rejection(svc().cash.deleteExpenseCategory(used));
      expect(inUse).toMatchObject({ code: "conflict", message: "هذا التصنيف مستخدم في مصروفات؛ عطّله بدل حذفه" });
      await svc().cash.setExpenseCategoryActive(used, false);
      const err = await rejection(expense({ categoryId: used }));
      expect(err.message).toBe("هذا التصنيف معطَّل؛ اختر تصنيفاً آخر");
    });
  });

  describe("closing the day", () => {
    it("in order: an earlier day with cash first", async () => {
      await expense();
      const err = await rejection(
        close({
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
      const closing = await close({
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
        countedMinor: d.summary.expectedMinor - 5_000,
      };
      expect((await rejection(close(input))).message).toBe(
        "اكتب ملاحظة تشرح الفرق",
      );
      const c = await close({ ...input, notes: "عجز 50" });
      expect(c.differenceMinor).toBe(-5_000);
    });

    it("is not for whom cannot close (branch manager)", async () => {
      await as("branchManager");
      const err = await rejection(
        close({
          date: LAST_SEEDED,
          countedMinor: 0,
        }),
      );
      expect(err.code).toBe("forbidden");
    });
  });

  describe("a closed day takes no cash", () => {
    it("refuses a cash receipt dated on it, and says to use today", async () => {
      await as("owner"); // may backdate
      const closed = h.seed.db.cashDayClosings.find(
        (c) => c.cashboxId === box().id && c.reopenedAt === null,
      );
      const err = await rejection(
        svc().finance.createPayment(cashPayment({ receivedOn: closed?.date })),
      );
      expect(err.message).toBe(LOCKED_DAY_MESSAGE);
      // A transfer is not cash: it may still be dated on that day.
      const ok = await svc().finance.createPayment(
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
      await close({
        countedMinor: d.summary.expectedMinor,
      });
      expect(
        (await rejection(svc().finance.createPayment(cashPayment()))).message,
      ).toBe(TODAY_CLOSED_MESSAGE);
      expect((await rejection(expense())).message).toBe(TODAY_CLOSED_MESSAGE);
    });

    it("cancelling an old cash receipt gives the cash back today, not on its day", async () => {
      await as("accountant");
      const old = h.seed.db.payments.find(
        (p) =>
          p.status === "approved" &&
          p.cashboxId === box().id &&
          p.receivedOn < LAST_SEEDED &&
          h.seed.db.paymentLines.some(
            (l) => l.paymentId === p.id && l.method === "cash",
          ),
      );
      if (!old) throw new Error("no old cash receipt");
      const frozen = h.seed.db.cashDayClosings.find(
        (c) =>
          c.cashboxId === box().id &&
          c.date === old.receivedOn &&
          c.reopenedAt === null,
      )?.summary;
      expect(frozen).toBeDefined();
      await cancelReceipt(old.id, "إيصال مكرر");
      const back = (await movementsOf(old.id)).filter((m) => m.kind === "payment_reversal");
      expect(back.length).toBeGreaterThan(0);
      expect(back.every((m) => m.occurredOn === SEED_TODAY)).toBe(true);
      expect((await day()).summary.cancelledReceipts.count).toBe(1);
      expect((await day(old.receivedOn)).summary).toEqual(frozen);
    });
  });

  it("a closed day keeps the figures it closed on; a transfer written on it later does not change them", async () => {
    await closeLastSeeded();
    const closing = await close({ countedMinor: (await day()).summary.expectedMinor });
    await expense({ method: "bank_transfer" });
    const view = await day();
    expect(view.summary).toEqual(closing.summary);
    expect(view.entries.some((x) => x.expense?.method === "bank_transfer")).toBe(true);
  });

  it("student affairs see nothing of the cash", async () => {
    await as("studentAffairs");
    const { cash } = svc();
    for (const read of [
      () => cash.listExpenseCategories(),
      () => cash.listExpenses({ branchId: null }),
      () => cash.overview({ branchId: null }),
      () => day(),
    ])
      expect((await rejection(read())).code).toBe("forbidden");
  });

  it("the overview counts the day's expenses without the cancelled ones", async () => {
    const count = async () => (await svc().cash.overview({ branchId: ryd() }))[0]?.expensesCount ?? -1;
    const before = await count();
    const e = await expense();
    await expense();
    expect(await count()).toBe(before + 2);
    await cancel(e.id, "سُجّل مرتين");
    expect(await count()).toBe(before + 1);
  });

  describe("the day a cancelled expense goes back to", () => {
    it("its own, while that is open", async () => {
      await as("owner");
      const e = await expense({ date: LAST_SEEDED });
      const cancelled = await cancel(e.id, "سُجّل مرتين");
      expect(cancelled.cancelledOn).toBe(LAST_SEEDED);
      expect((await movementsOf(e.id)).map((m) => m.occurredOn)).toEqual([LAST_SEEDED, LAST_SEEDED]);
    });

    it("today, once its own is closed; nowhere while today is closed too", async () => {
      await as("owner");
      const e = await expense({ date: LAST_SEEDED });
      await closeLastSeeded();
      const today = await close({ countedMinor: (await day()).summary.expectedMinor });
      expect((await rejection(cancel(e.id, "سُجّل مرتين"))).message).toBe(TODAY_CLOSED_MESSAGE);
      expect(await movementsOf(e.id)).toHaveLength(1);
      await reopen(today.id, "إلغاء مصروف");
      expect((await cancel(e.id, "سُجّل مرتين")).cancelledOn).toBe(SEED_TODAY);
    });
  });

  describe("reopening", () => {
    it("is not for whom cannot close (branch manager)", async () => {
      const closing = await closeLastSeeded();
      await as("branchManager");
      expect((await rejection(reopen(closing.id, "مراجعة"))).code).toBe("forbidden");
      expect((await closings()).find((c) => c.id === closing.id)?.reopenedAt).toBeNull();
    });

    it("the last closed day only, with a reason, then cash is allowed again", async () => {
      const closing = await closeLastSeeded();
      const older = (await closings()).find(
        (c) =>
          c.reopenedAt === null &&
          c.date < LAST_SEEDED,
      );
      if (!older) throw new Error("no older closing");
      expect(
        (await rejection(reopen(older.id, "مراجعة")))
          .message,
      ).toBe("لا يُعاد فتح إلا آخر يوم مقفل");
      expect(
        (await rejection(reopen(closing.id, ""))).message,
      ).toBe("اكتب سبب إعادة الفتح");

      const reopened = await reopen(closing.id, "نسيت مصروفاً");
      expect(reopened.reopenedBy).toBe(h.seed.users.financeAffairs);
      expect(
        (await h.probe.rows<AuditLog>("auditLogs", { action: "cash.reopen", reason: "نسيت مصروفاً" })).length === 1,
      ).toBe(true);
      await expense({ date: LAST_SEEDED });
      expect((await day()).pendingDays).toEqual([LAST_SEEDED]);
      // Closed again: a new row; the reopened one stays as history.
      const again = await closeLastSeeded();
      expect(again.id).not.toBe(closing.id);
      const rows = (
        await svc().cash.listClosings({ cashboxId: box().id, pageSize: 5 })
      ).items;
      expect(rows.filter((r) => r.date === LAST_SEEDED)).toHaveLength(2);
    });
  });

  describe("cancelling the receipt of a closed day (payments:cancel_closed)", () => {
    const oldCashReceipt = () => {
      const p = h.seed.db.payments.find(
        (x) =>
          x.status === "approved" &&
          x.cashboxId === box().id &&
          x.receivedOn < LAST_SEEDED &&
          h.seed.db.paymentLines.some((l) => l.paymentId === x.id && l.method === "cash"),
      );
      if (!p) throw new Error("no old cash receipt");
      return p;
    };

    it("only the accountant and the owner hold the action", () => {
      const holders = h.seed.db.roles
        .filter((r) =>
          h.seed.db.permissions.some(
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
      const view = await svc().finance.getReceipt(old.id);
      expect(view.dayClosed).toBe(true);
      expect(view.can.cancel).toBe(true);
      expect(view.can.cancelClosed).toBe(false);
      expect(
        (await rejection(cancelReceipt(old.id, "خطأ")))
          .code,
      ).toBe("forbidden");
      expect(await statusOf(old.id)).toBe("approved");

      await as("accountant");
      const ok = await svc().finance.getReceipt(old.id);
      expect(ok.can.cancelClosed).toBe(true);
      await cancelReceipt(old.id, "إيصال مكرر");
      expect(await statusOf(old.id)).toBe("cancelled");
    });

    it("a receipt of the open day is still cancelled with payments:cancel alone", async () => {
      const p = await svc().finance.createPayment(cashPayment());
      expect((await svc().finance.getReceipt(p.id)).dayClosed).toBe(false);
      await cancelReceipt(p.id, "خطأ في المبلغ");
      expect(await statusOf(p.id)).toBe("cancelled");
    });

    it("once its own day is closed, the same receipt needs the stronger action", async () => {
      await closeLastSeeded();
      const p = await svc().finance.createPayment(cashPayment());
      const d = await day();
      await close({
        countedMinor: d.summary.expectedMinor,
      });
      expect((await svc().finance.getReceipt(p.id)).dayClosed).toBe(true);
      expect(
        (await rejection(cancelReceipt(p.id, "خطأ")))
          .code,
      ).toBe("forbidden");
      await as("owner");
      // Today is closed, so even the owner must reopen it before cash moves.
      expect(
        (await rejection(cancelReceipt(p.id, "خطأ")))
          .message,
      ).toBe(TODAY_CLOSED_MESSAGE);
    });
  });

  describe("the figures of an edited expense", () => {
    it("as a transfer it is listed once, with its last amount, in the day and in the figures", async () => {
      const outOf = async (date?: IsoDate) =>
        (await day(date)).summary.nonCash.find((r) => r.method === "bank_transfer") ?? { count: 0, inMinor: 0, outMinor: 0 };
      const before = await outOf();
      const e = await expense({ method: "bank_transfer", amountMinor: 40_000 });
      const edited = await edit(e, { amountMinor: 25_000 });
      expect(await outOf()).toEqual({ ...before, method: "bank_transfer", count: before.count + 1, outMinor: before.outMinor + 25_000 });
      expect((await day()).entries.filter((x) => x.expense?.id === e.id)).toHaveLength(1);
      // Then taken from the drawer instead: nothing of it is left among the transfers.
      const expected = (await day()).summary.expectedMinor;
      await edit(edited, { method: "cash" });
      expect(await outOf()).toMatchObject({ count: before.count, outMinor: before.outMinor });
      expect((await day()).summary.expectedMinor).toBe(expected - 25_000);
    });

    it("moved to another open day, it leaves the first one", async () => {
      const e = await expense({ amountMinor: 1_000 });
      const today = (await day()).summary.expectedMinor;
      const yesterday = (await day(LAST_SEEDED)).summary.expectedMinor;
      await edit(e, { date: LAST_SEEDED });
      expect((await day(LAST_SEEDED)).summary.expectedMinor).toBe(yesterday - 1_000);
      // Today opens on 1000 less and spends 1000 less: the same drawer.
      expect((await day()).summary.expectedMinor).toBe(today);
      expect((await day()).entries.filter((x) => x.expense?.id === e.id)).toEqual([]);
      expect((await day(LAST_SEEDED)).entries.filter((x) => x.expense?.id === e.id)).toHaveLength(1);
    });

    it("a transfer moved to another open day leaves the first one too", async () => {
      const e = await expense({ method: "bank_transfer" });
      const other = async () => (await day()).summary.nonCash.find((r) => r.method === "bank_transfer");
      await edit(e, { date: LAST_SEEDED });
      expect((await day()).entries.filter((x) => x.expense?.id === e.id)).toEqual([]);
      expect(await other()).toBeUndefined();
      expect((await day(LAST_SEEDED)).entries.filter((x) => x.expense?.id === e.id)).toHaveLength(1);
    });

    it("edited then cancelled, the day lists it and its cancellation, not the edit", async () => {
      const e = await expense();
      await edit(e, { amountMinor: 30_000 });
      await cancel(e.id, "سُجّل خطأ");
      const lines = (await day()).entries.filter((x) => x.expense?.id === e.id);
      expect(lines.map((x) => x.kind).sort()).toEqual(["expense", "expense_reversal"]);
      expect(lines.every((x) => !x.expense?.canEdit && !x.expense?.canCancel)).toBe(true);
      expect((await rejection(edit(e, { amountMinor: 1 }))).message).toBe("المصروف ملغى؛ لا يُعدَّل");
      expect((await rejection(cancel(e.id, "مرة أخرى"))).message).toBe("المصروف ملغى من قبل");
    });
  });

  describe("what an expense may be", () => {
    it("not dated after today, in an unknown category, or of nothing", async () => {
      const tomorrow = addDays(SEED_TODAY, 1);
      expect((await rejection(expense({ date: tomorrow }))).message).toBe("لا يُسجَّل مصروف بتاريخ بعد اليوم");
      expect((await rejection(expense({ categoryId: newKey() }))).message).toBe("اختر تصنيف المصروف");
      expect((await rejection(expense({ amountMinor: 0 }))).message).toBe("اكتب مبلغ المصروف");
      const e = await expense();
      expect((await rejection(edit(e, { date: tomorrow }))).message).toBe("لا يُسجَّل مصروف بتاريخ بعد اليوم");
    });

    it("a transfer is edited only while its day is open, like cash, but may be written on a closed one", async () => {
      await closeLastSeeded();
      const e = await expense({ method: "bank_transfer", date: LAST_SEEDED });
      expect((await rejection(edit(e, { amountMinor: 1_000 }))).code).toBe("conflict");
      // Nor is an expense of an open day moved into a closed one.
      const today = await expense();
      expect((await rejection(edit(today, { date: LAST_SEEDED }))).message).toBe(LOCKED_DAY_MESSAGE);
    });

    it("an expense keeps its category once it is switched off; another cannot take it", async () => {
      await as("accountant");
      const used = category("صيانة");
      const e = await expense({ categoryId: used });
      const other = await expense();
      await svc().cash.setExpenseCategoryActive(used, false);
      expect((await edit(e, { amountMinor: 2_000 })).categoryId).toBe(used);
      expect((await rejection(edit(other, { categoryId: used }))).message).toBe("هذا التصنيف معطَّل؛ اختر تصنيفاً آخر");
      const list = await svc().cash.listExpenseCategories();
      expect(list.canManage).toBe(true);
      expect(list.categories.find((c) => c.id === used)).toMatchObject({ inUse: true });
      expect((await svc().cash.setExpenseCategoryActive(used, true)).archivedAt).toBeNull();
    });
  });

  describe("the lists", () => {
    it("expenses by category, dates and words of the description", async () => {
      const e = await expense({ description: "صيانة المُكيّف" });
      const list = (over: object) => svc().cash.listExpenses({ branchId: null, pageSize: 200, ...over });
      const ids = async (over: object) => (await list(over)).items.map((x) => x.id);
      expect(await ids({ search: "المكيف" })).toEqual([e.id]);
      expect(await ids({ from: SEED_TODAY })).toContain(e.id);
      expect(await ids({ to: LAST_SEEDED })).not.toContain(e.id);
      expect(await ids({ categoryId: category("إيجار") })).not.toContain(e.id);
      expect(await ids({ branchId: h.seed.scenarios.branches.jeddah })).not.toContain(e.id);
      const all = await list({});
      expect(all.items.map((x) => x.date)).toEqual(all.items.map((x) => x.date).sort().reverse());
      expect(all.total).toBe((await h.probe.rows<Expense>("expenses", { branchId: ryd() })).length);
    });

    it("the ledger of a cashbox, between two dates, a page at a time", async () => {
      const own = (await h.probe.rows<CashMovement>("cashMovements", { cashboxId: box().id })).filter((m) => m.occurredOn <= LAST_SEEDED);
      const p = await svc().cash.listMovements({ cashboxId: box().id, to: LAST_SEEDED, pageSize: 3 });
      expect(p).toMatchObject({ total: own.length, page: 1, pageSize: 3 });
      expect(p.items).toHaveLength(3);
      expect(p.items[0]?.occurredOn).toBe(own.map((m) => m.occurredOn).sort().at(-1));
      expect((await svc().cash.listMovements({ cashboxId: box().id, from: addDays(SEED_TODAY, 1) })).total).toBe(0);
    });

    it("the drawer's balance is what tomorrow opens on, on the box and on the card of the day", async () => {
      await expense({ amountMinor: 1_500 });
      await expense({ amountMinor: 700, method: "bank_transfer" });
      const expected = (await day()).summary.expectedMinor;
      const [b] = await svc().cash.listCashboxes({ branchId: ryd() });
      expect(b?.balance).toEqual({ amountMinor: expected, currency: box().currency });
      const [o] = await svc().cash.overview({ branchId: ryd() });
      expect(o).toMatchObject({
        expectedMinor: expected, today: SEED_TODAY, todayClosed: false, pendingDays: [LAST_SEEDED, SEED_TODAY],
        expensesCount: 2, receiptsCount: 0, hasActivity: true,
      });
    });
  });

  describe("what is outside the caller's branches", () => {
    it("is not found, and is in no list", async () => {
      const other = h.seed.db.cashboxes.find((c) => c.branchId === h.seed.scenarios.branches.jeddah);
      if (!other) throw new Error("no other cashbox");
      const theirs = (await h.probe.rows<Expense>("expenses", { cashboxId: other.id }))[0];
      const [closing] = await h.probe.rows<CashDayClosing>("cashDayClosings", { cashboxId: other.id });
      if (!theirs || !closing) throw new Error("nothing in the other branch");
      expect((await rejection(svc().cash.getDay({ cashboxId: other.id }))).code).toBe("not_found");
      expect((await rejection(svc().cash.listMovements({ cashboxId: other.id }))).code).toBe("not_found");
      expect((await rejection(svc().cash.listClosings({ cashboxId: other.id }))).code).toBe("not_found");
      expect((await rejection(expense({ cashboxId: other.id }))).code).toBe("not_found");
      expect((await rejection(close({ cashboxId: other.id, countedMinor: 0 }))).code).toBe("not_found");
      expect((await rejection(reopen(closing.id, "ليس لي"))).code).toBe("not_found");
      expect((await rejection(cancel(theirs.id, "ليس لي"))).code).toBe("not_found");
      expect((await rejection(edit(theirs, { amountMinor: 1 }))).code).toBe("not_found");
      expect((await svc().cash.listCashboxes({ branchId: null })).map((b) => b.id)).toEqual([box().id]);
      expect((await svc().cash.overview({ branchId: null })).map((b) => b.cashboxId)).toEqual([box().id]);
      expect((await svc().cash.listExpenses({ branchId: null, pageSize: 200 })).items.every((e) => e.branchId === ryd())).toBe(true);
    });
  });

  describe("the form's key", () => {
    it("each change sent twice is done once, and the same key takes no other change", async () => {
      const counts = async () => [
        (await h.probe.rows("cashMovements")).length,
        (await h.probe.rows("expenses")).length,
        (await h.probe.rows("cashDayClosings")).length,
        (await h.probe.rows("auditLogs")).length,
      ];
      const twice = async <T>(send: (key: string) => Promise<T>, other: (key: string) => Promise<unknown>) => {
        const key = newKey();
        const first = await send(key);
        const after = await counts();
        expect(await send(key)).toEqual(first);
        expect((await rejection(other(key))).code).toBe("conflict");
        expect(await counts()).toEqual(after);
        return first;
      };
      const e = await twice((k) => expense({}, k), (k) => expense({ amountMinor: 1 }, k));
      await twice((k) => edit(e, { amountMinor: 2_000 }, k), (k) => edit(e, { amountMinor: 3_000 }, k));
      await twice((k) => cancel(e.id, "سُجّل خطأ", k), (k) => cancel(e.id, "سبب آخر", k));
      const { expectedMinor } = (await day(LAST_SEEDED)).summary;
      const c = await twice(
        (k) => close({ date: LAST_SEEDED, countedMinor: expectedMinor }, k),
        (k) => close({ date: LAST_SEEDED, countedMinor: 0, notes: "عجز" }, k),
      );
      await twice((k) => reopen(c.id, "نسيت مصروفاً", k), (k) => reopen(c.id, "سبب آخر", k));
    });
  });

  it("answers nothing where the cash module is off", async () => {
    const off = await make({ modules: ["core", "fees"] });
    try {
      await off.as("owner");
      const cash = off.services.cash;
      expect((await rejection(cash.overview({ branchId: null }))).code).toBe("module_disabled");
      expect((await rejection(cash.closeDay({ cashboxId: box().id, date: SEED_TODAY, countedMinor: 0 }, newKey()))).code).toBe("module_disabled");
    } finally {
      await off.close();
    }
  });
});
