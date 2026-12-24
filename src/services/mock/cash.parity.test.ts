/**
 * The expenses (DEC-030, DEC-050), on the mock and on the real server: what
 * they write in the ledger, who may correct them and when, the categories,
 * and the form's key; and that an earlier day's receipt needs the
 * accountant. What only a database can show is in
 * server/test/cash-server.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  AuditLog,
  CashMovement,
  CreateExpenseInput,
  CreatePaymentInput,
  Expense,
  ExpenseCategory,
  Id,
  Payment,
  UpdateExpenseInput,
} from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { SEED_TODAY } from "@/mocks/seed";
import { addDays } from "@/shared/dates";
import { EDIT_OWN_EXPENSE_ONLY, PAST_EXPENSE } from "@/shared/expenses";
import { parityTargets, type Parity } from "@/test/parity";

const YESTERDAY = addDays(SEED_TODAY, -1);
const newKey = (): string => crypto.randomUUID();

const rejection = async (p: Promise<unknown>) => {
  const err: unknown = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  return err as AppError;
};

describe.each(parityTargets)("the expenses (%s)", (_kind, make) => {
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
        branchId: ryd(),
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
  /** What the ledger of the branch holds in cash, all days together. */
  const cashHeld = async () =>
    (await h.probe.rows<CashMovement>("cashMovements", { cashboxId: box().id }))
      .filter((m) => m.method === "cash")
      .reduce((s, m) => s + (m.direction === "in" ? m.amountMinor : -m.amountMinor), 0);
  const movementsOf = (sourceId: Id) => h.probe.rows<CashMovement>("cashMovements", { sourceId });
  const statusOf = async (id: Id) => (await h.probe.rows<Payment>("payments", { id }))[0]?.status;
  const cancelReceipt = (id: Id, reason: string) => svc().finance.cancelPayment(id, { reason }, newKey());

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

  describe("recording and correcting", () => {
    it("a cash expense leaves the cash at once; a transfer does not", async () => {
      const before = await cashHeld();
      const e = await expense();
      expect(e).toMatchObject({ branchId: ryd(), cashboxId: box().id, currency: box().currency, method: "cash" });
      expect(await cashHeld()).toBe(before - 35_000);
      await expense({ method: "bank_transfer", amountMinor: 90_000 });
      expect(await cashHeld()).toBe(before - 35_000);
    });

    it("may be dated on any earlier day: no day is closed", async () => {
      const e = await expense({ date: addDays(SEED_TODAY, -40) });
      expect((await movementsOf(e.id)).map((m) => m.occurredOn)).toEqual([addDays(SEED_TODAY, -40)]);
    });

    it("needs a description of 3 letters or more", async () => {
      const err = await rejection(expense({ description: "ك " }));
      expect(err.message).toBe("اكتب وصفاً من 3 أحرف فأكثر");
    });

    it("who recorded it edits and cancels it on its own day", async () => {
      const e = await expense();
      expect((await edit(e, { amountMinor: 30_000 })).amountMinor).toBe(30_000);
      expect(await cancel(e.id, "سُجّل خطأ")).toMatchObject({ status: "cancelled", cancelledOn: SEED_TODAY });
      expect((await rejection(edit(e, { amountMinor: 1 }))).message).toBe("المصروف ملغى؛ لا يُعدَّل");
      expect((await rejection(cancel(e.id, "مرة أخرى"))).message).toBe("المصروف ملغى من قبل");
    });

    it("an edit reverses the live movement on its day and writes a new one", async () => {
      const before = await cashHeld();
      const e = await expense({ amountMinor: 40_000 });
      await edit(e, { amountMinor: 25_000 });
      const rows = await movementsOf(e.id);
      // Append-only: the original stays, a reversal points at it, a new one follows.
      expect(rows.map((m) => [m.kind, m.direction, m.amountMinor])).toEqual([
        ["expense", "out", 40_000],
        ["expense_reversal", "in", 40_000],
        ["expense", "out", 25_000],
      ]);
      expect(rows[1]?.reversesMovementId).toBe(rows[0]?.id);
      expect(await cashHeld()).toBe(before - 25_000);
      // A second edit reverses the latest live movement, not the first one.
      await edit(e, { amountMinor: 10_000, date: YESTERDAY });
      const again = await movementsOf(e.id);
      expect(again.at(-2)).toMatchObject({ reversesMovementId: rows[2]?.id, occurredOn: SEED_TODAY });
      expect(again.at(-1)).toMatchObject({ amountMinor: 10_000, occurredOn: YESTERDAY });
      expect(await cashHeld()).toBe(before - 10_000);
    });

    it("cancelling gives back what it last was, and only that", async () => {
      const before = await cashHeld();
      const e = await expense({ amountMinor: 40_000 });
      await edit(e, { amountMinor: 25_000 });
      await cancel(e.id, "خطأ");
      expect(await cashHeld()).toBe(before);
      expect(await movementsOf(e.id)).toHaveLength(4);
    });

    it("someone else's expense is not corrected by المسؤول المالي", async () => {
      await as("accountant");
      const e = await expense();
      await as("financeAffairs");
      for (const p of [cancel(e.id, "ليس لي"), edit(e, { amountMinor: 1 })])
        expect(await rejection(p)).toMatchObject({ code: "forbidden", message: EDIT_OWN_EXPENSE_ONLY });
    });

    it("once its day is over, only the accountant: edited on its day, given back today", async () => {
      const e = await expense({ date: YESTERDAY });
      for (const p of [cancel(e.id, "خطأ"), edit(e, { amountMinor: 1_000 })])
        expect(await rejection(p)).toMatchObject({ code: "forbidden", message: PAST_EXPENSE });

      await as("accountant");
      await edit(e, { amountMinor: 1_000 });
      expect((await cancel(e.id, "فاتورة مكررة")).cancelledOn).toBe(SEED_TODAY);
      expect((await movementsOf(e.id)).map((m) => [m.kind, m.amountMinor, m.occurredOn])).toEqual([
        ["expense", 35_000, YESTERDAY],
        ["expense_reversal", 35_000, YESTERDAY],
        ["expense", 1_000, YESTERDAY],
        ["expense_reversal", 1_000, SEED_TODAY],
      ]);
      expect(
        await h.probe.rows<AuditLog>("auditLogs", { action: "expense.cancel_after_closing", reason: "فاتورة مكررة" }),
      ).toHaveLength(1);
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

  it("student affairs see nothing of the expenses", async () => {
    await as("studentAffairs");
    const { cash } = svc();
    for (const read of [
      () => cash.listExpenseCategories(),
      () => cash.listExpenses({ branchId: null }),
      () => cash.journal({ branchId: null }),
    ])
      expect((await rejection(read())).code).toBe("forbidden");
  });

  describe("cancelling an earlier day's receipt (payments:cancel_closed)", () => {
    const oldCashReceipt = () => {
      const p = h.seed.db.payments.find(
        (x) =>
          x.status === "approved" &&
          x.cashboxId === box().id &&
          x.receivedOn < SEED_TODAY &&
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

    it("the collector cannot cancel it; the accountant can, and the cash goes back today", async () => {
      const old = oldCashReceipt();
      const view = await svc().finance.getReceipt(old.id);
      expect(view.dayPassed).toBe(true);
      expect(view.can.cancel).toBe(true);
      expect(view.can.cancelPast).toBe(false);
      expect(
        (await rejection(cancelReceipt(old.id, "خطأ")))
          .code,
      ).toBe("forbidden");
      expect(await statusOf(old.id)).toBe("approved");

      await as("accountant");
      const ok = await svc().finance.getReceipt(old.id);
      expect(ok.can.cancelPast).toBe(true);
      await cancelReceipt(old.id, "إيصال مكرر");
      expect(await statusOf(old.id)).toBe("cancelled");
      const back = (await movementsOf(old.id)).filter((m) => m.kind === "payment_reversal");
      expect(back.length).toBeGreaterThan(0);
      expect(back.every((m) => m.occurredOn === SEED_TODAY)).toBe(true);
    });

    it("today's receipt is cancelled with payments:cancel alone", async () => {
      const p = await svc().finance.createPayment(cashPayment());
      expect((await svc().finance.getReceipt(p.id)).dayPassed).toBe(false);
      await cancelReceipt(p.id, "خطأ في المبلغ");
      expect(await statusOf(p.id)).toBe("cancelled");
    });

    it("the accountant dates a cash receipt on any earlier day", async () => {
      await as("accountant");
      const on = h.seed.db.payments.find((p) => p.status === "approved" && p.cashboxId === box().id && p.receivedOn < SEED_TODAY);
      const p = await svc().finance.createPayment(cashPayment({ receivedOn: on?.receivedOn }));
      expect((await movementsOf(p.id)).map((m) => m.occurredOn)).toEqual([on?.receivedOn]);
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
      expect(await ids({ to: YESTERDAY })).not.toContain(e.id);
      expect(await ids({ categoryId: category("إيجار") })).not.toContain(e.id);
      expect(await ids({ branchId: h.seed.scenarios.branches.jeddah })).not.toContain(e.id);
      const all = await list({});
      expect(all.items.map((x) => x.date)).toEqual(all.items.map((x) => x.date).sort().reverse());
      expect(all.total).toBe((await h.probe.rows<Expense>("expenses", { branchId: ryd() })).length);
    });

    it("each one says whether the caller may correct it", async () => {
      const mine = await expense();
      const old = await expense({ date: YESTERDAY });
      const may = async (id: Id) =>
        (await svc().cash.listExpenses({ branchId: null, pageSize: 200 })).items.find((x) => x.id === id)?.canCorrect;
      expect([await may(mine.id), await may(old.id)]).toEqual([true, false]);
      await as("accountant");
      expect([await may(mine.id), await may(old.id)]).toEqual([true, true]);
      await cancel(mine.id, "سُجّل خطأ");
      expect(await may(mine.id)).toBe(false);
    });
  });

  describe("what is outside the caller's branches", () => {
    it("is not found, and is in no list", async () => {
      const other = h.seed.db.cashboxes.find((c) => c.branchId === h.seed.scenarios.branches.jeddah);
      if (!other) throw new Error("no other cashbox");
      const theirs = (await h.probe.rows<Expense>("expenses", { cashboxId: other.id }))[0];
      if (!theirs) throw new Error("nothing in the other branch");
      expect((await rejection(expense({ branchId: other.branchId }))).code).toBe("not_found");
      expect((await rejection(cancel(theirs.id, "ليس لي"))).code).toBe("not_found");
      expect((await rejection(edit(theirs, { amountMinor: 1 }))).code).toBe("not_found");
      expect((await svc().cash.listExpenses({ branchId: null, pageSize: 200 })).items.every((e) => e.branchId === ryd())).toBe(true);
    });
  });

  describe("the form's key", () => {
    it("each change sent twice is done once, and the same key takes no other change", async () => {
      const counts = async () => [
        (await h.probe.rows("cashMovements")).length,
        (await h.probe.rows("expenses")).length,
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
    });
  });

  it("answers nothing where the cash module is off", async () => {
    const off = await make({ modules: ["core", "fees"] });
    try {
      await off.as("owner");
      const cash = off.services.cash;
      expect((await rejection(cash.listExpenses({ branchId: null }))).code).toBe("module_disabled");
      expect((await rejection(cash.createExpenseCategory({ name: "نقل" }))).code).toBe("module_disabled");
    } finally {
      await off.close();
    }
  });
});
