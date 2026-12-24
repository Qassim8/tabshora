/**
 * «المحاسبة» (DEC-048) on the mock and on the real server: the journal is the
 * ledger in debit and credit, its filters, who may read it, and the overview.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  CashDayClosing,
  CashMovement,
  Expense,
  JournalEntry,
} from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { addDays } from "@/shared/dates";
import { SEED_TODAY } from "@/mocks/seed";
import { parityTargets, type Parity } from "@/test/parity";

const newKey = () => crypto.randomUUID();
const code = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof AppError ? e.code : e),
  );
const SUM = (rows: { amountMinor: number }[]) =>
  rows.reduce((s, r) => s + r.amountMinor, 0);

describe.each(parityTargets)("accounting (%s)", (_kind, make) => {
  let h: Parity;
  beforeEach(async () => {
    h = await make();
    await h.as("owner");
  });
  afterEach(() => h.close());

  const cash = () => h.services.cash;
  const ryd = () => h.seed.scenarios.branches.riyadh;
  const box = () => h.seed.db.cashboxes.find((c) => c.branchId === ryd())!;
  const category = (name: string) =>
    h.seed.db.expenseCategories.find((c) => c.name === name)!.id;
  const spend = (over: object = {}) =>
    cash().createExpense(
      {
        cashboxId: box().id,
        categoryId: category("صيانة"),
        amountMinor: 700,
        description: "إصلاح المُكيّف",
        date: SEED_TODAY,
        ...over,
      },
      newKey(),
    );
  const edit = (e: Expense, over: object) =>
    cash().updateExpense(
      e.id,
      {
        categoryId: e.categoryId,
        amountMinor: e.amountMinor,
        description: e.description,
        method: e.method,
        date: e.date,
        ...over,
      },
      newKey(),
    );
  const pay = (amountMinor = 5000) =>
    h.services.finance.createPayment({
      idempotencyKey: newKey(),
      familyAccountId: h.seed.scenarios.families.threeKids,
      cashboxId: box().id,
      currency: box().currency,
      receivedOn: SEED_TODAY,
      notes: null,
      approve: true,
      lines: [
        {
          method: "cash",
          currency: box().currency,
          amountMinor,
          reference: null,
          attachmentId: null,
        },
      ],
    });
  const entries = async (over: object = {}): Promise<JournalEntry[]> => {
    const all: JournalEntry[] = [];
    for (let page = 1; ; page += 1) {
      const p = await cash().journal({
        branchId: null,
        pageSize: 200,
        page,
        ...over,
      });
      all.push(...p.items);
      if (all.length >= p.total || p.items.length === 0) return all;
    }
  };
  const overview = (over: object = {}) =>
    cash().accountingOverview({
      branchId: null,
      from: addDays(SEED_TODAY, -90),
      to: SEED_TODAY,
      ...over,
    });

  it("holds every row of the ledger once, newest first", async () => {
    const rows = await h.probe.rows<CashMovement>("cashMovements");
    const all = await entries();
    expect(all.length).toBeGreaterThan(5);
    expect(new Set(all.map((e) => e.id))).toEqual(new Set(rows.map((r) => r.id)));
    expect(SUM(all)).toBe(SUM(rows));
    const dates = all.map((e) => e.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it("shows a payment and its cancellation as opposite entries of one receipt", async () => {
    const p = await pay();
    await h.services.finance.cancelPayment(
      p.id,
      { reason: "سُجّل خطأً" },
      newKey(),
    );
    const both = await entries({ sourceId: p.id });
    expect(both.map((e) => e.type).sort()).toEqual([
      "fee_cancellation",
      "fee_collection",
    ]);
    const [inn, out] = [
      both.find((e) => e.type === "fee_collection")!,
      both.find((e) => e.type === "fee_cancellation")!,
    ];
    expect([inn.debit, inn.credit]).toEqual([out.credit, out.debit]);
    expect(inn).toMatchObject({
      reference: p.number,
      paymentId: p.id,
      amountMinor: 5000,
    });
  });

  it("filters by type: the fees collected, the expenses, each alone", async () => {
    await pay();
    await spend();
    const all = await entries();
    for (const type of [
      "fee_collection",
      "expense",
      "fee_cancellation",
      "fee_refund",
      "expense_cancellation",
      "other",
    ] as const)
      expect((await entries({ type })).map((e) => e.id).sort()).toEqual(
        all.filter((e) => e.type === type).map((e) => e.id).sort(),
      );
    expect((await entries({ type: "fee_collection" })).length).toBeGreaterThan(0);
  });

  it("finds an entry by its number, receipt, payer, description or category", async () => {
    const p = await pay();
    const e = await spend();
    const [fee] = await entries({ sourceId: p.id });
    const [cost] = await entries({ sourceId: e.id });
    const ids = async (search: string) =>
      (await entries({ search })).map((x) => x.id);
    expect(await ids(fee!.number.toLowerCase())).toEqual([fee!.id]);
    expect(await ids(p.number!)).toEqual([fee!.id]);
    expect(await ids(p.receipt!.payer.fullName)).toContain(fee!.id);
    expect(await ids("المكيف")).toEqual([cost!.id]);
    expect(await ids("صيانه")).toContain(cost!.id);
    expect(await ids("لا شيء بهذا الاسم")).toEqual([]);
  });

  it("an edited expense has one entry, with its last values; a cancelled one has two", async () => {
    const e = await spend();
    await edit(e, { amountMinor: 800 });
    await edit(e, { amountMinor: 900 });
    expect((await entries({ sourceId: e.id })).map((x) => x.amountMinor)).toEqual([900]);
    await cash().cancelExpense(e.id, { reason: "سُجّل خطأً" }, newKey());
    // The clock stands still here, so which of the undone amounts is kept is
    // not fixed; there is one expense and its own cancellation.
    const left = await entries({ sourceId: e.id });
    expect(left.map((x) => x.type).sort()).toEqual([
      "expense",
      "expense_cancellation",
    ]);
    expect(left[0]!.amountMinor).toBe(left[1]!.amountMinor);
    expect(left[0]!.debit).toEqual(left[1]!.credit);
  });

  it("the branch and the dates narrow it", async () => {
    const e = await spend();
    const [id] = (await entries({ sourceId: e.id })).map((x) => x.id);
    const ids = async (over: object) => (await entries(over)).map((x) => x.id);
    expect(await ids({ from: SEED_TODAY, to: SEED_TODAY })).toContain(id);
    expect(await ids({ to: addDays(SEED_TODAY, -1) })).not.toContain(id);
    expect(await ids({ branchId: h.seed.scenarios.branches.jeddah })).not.toContain(id);
    expect((await entries({ branchId: ryd() })).every((x) => x.branchId === ryd())).toBe(true);
  });

  it("is for the owner and the accountant alone", async () => {
    for (const who of ["financeAffairs", "branchManager", "teacher"] as const) {
      await h.as(who);
      expect(await code(cash().journal({ branchId: null }))).toBe("forbidden");
      expect(await code(overview())).toBe("forbidden");
    }
    await h.as("accountant");
    expect((await cash().journal({ branchId: null })).total).toBeGreaterThan(0);
  });

  it("the overview says what the ledger says, and moves with it", async () => {
    const at = async () =>
      (await overview({ branchId: ryd() })).currencies.find(
        (c) => c.currency === box().currency,
      )!;
    const before = await at();
    await pay(5000);
    await spend({ amountMinor: 700 });
    await spend({ amountMinor: 300, method: "bank_transfer" });
    const after = await at();
    expect(after.collectedMinor - before.collectedMinor).toBe(5000);
    expect(after.spentMinor - before.spentMinor).toBe(1000);
    expect(after.netMinor).toBe(after.collectedMinor - after.spentMinor);
    expect(after.bankMinor - before.bankMinor).toBe(-300);
    expect(SUM(after.expenses)).toBe(after.spentMinor);
    expect(after.monthly.at(-1)!.month).toBe(SEED_TODAY.slice(0, 7));
    const closings = (
      await h.probe.rows<CashDayClosing>("cashDayClosings", { branchId: ryd() })
    ).filter((c) => c.reopenedAt === null);
    expect(after.handedOverMinor).toBe(
      closings.reduce((s, c) => s + c.handedOverMinor, 0),
    );
    // The journal of the same period adds up to the same.
    const own = (
      await entries({
        branchId: ryd(),
        from: addDays(SEED_TODAY, -90),
        to: SEED_TODAY,
      })
    ).filter((e) => e.currency === box().currency);
    const net = (inn: string, ...outs: string[]) =>
      SUM(own.filter((e) => e.type === inn)) -
      SUM(own.filter((e) => outs.includes(e.type)));
    expect(net("fee_collection", "fee_cancellation", "fee_refund")).toBe(after.collectedMinor);
    expect(net("expense", "expense_cancellation")).toBe(after.spentMinor);
  });

  it("refuses a period that is not one", async () => {
    expect(await code(overview({ from: SEED_TODAY, to: addDays(SEED_TODAY, -1) }))).toBe("validation");
  });

  it("the list of expenses says who, what may be done, and its total", async () => {
    const day = { branchId: ryd(), from: SEED_TODAY, to: SEED_TODAY };
    const kept = await spend({ amountMinor: 700 });
    const gone = await spend({ amountMinor: 50 });
    await cash().cancelExpense(gone.id, { reason: "سُجّل خطأً" }, newKey());
    const list = await cash().listExpenses(day);
    expect(list.total).toBe(2);
    expect(list.totals).toEqual([
      { currency: box().currency, count: 1, amountMinor: 700 },
    ]);
    const owner = h.seed.db.users.find((u) => u.id === h.seed.users.owner)!;
    expect(list.items.find((e) => e.id === kept.id)).toMatchObject({
      categoryName: "صيانة",
      createdByName: owner.fullName,
      dayClosed: false,
      canEdit: true,
      canCancel: true,
    });
    expect(list.items.find((e) => e.id === gone.id)).toMatchObject({
      canEdit: false,
      canCancel: false,
    });
    // A closed day is told by the closings, whatever the method.
    const all = await cash().listExpenses({ branchId: null, pageSize: 200 });
    const closings = (
      await h.probe.rows<CashDayClosing>("cashDayClosings")
    ).filter((c) => c.reopenedAt === null);
    for (const e of all.items)
      expect(e.dayClosed).toBe(
        closings.some((c) => c.cashboxId === e.cashboxId && c.date >= e.date),
      );
    expect(all.items.some((e) => e.dayClosed)).toBe(true);
    // Someone else's expense is not the clerk's to change.
    await h.as("financeAffairs");
    expect(
      (await cash().listExpenses(day)).items.find((e) => e.id === kept.id),
    ).toMatchObject({ canEdit: false, canCancel: false });
  });
});
