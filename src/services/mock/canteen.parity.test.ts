/**
 * «المقصف» (DEC-049) on the mock and on the real server: the daily revenue in
 * paper and coins, the purchases, the week, and that it stays its own account.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  AuditLog,
  CreateCanteenPurchaseInput,
  CreateCanteenRevenueInput,
} from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import {
  CANTEEN_CANCELLED,
  CANTEEN_DAY_TAKEN,
  CANTEEN_FRIDAY,
  CANTEEN_FUTURE,
  canteenWeekOf,
} from "@/shared/canteen";
import { addDays } from "@/shared/dates";
import { SEED_TODAY } from "@/mocks/seed";
import { parityTargets, type Parity } from "@/test/parity";

const newKey = () => crypto.randomUUID();
const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof AppError ? [e.code, e.message] : e),
  );
const code = async (p: Promise<unknown>) => {
  const f = await failure(p);
  return Array.isArray(f) ? (f[0] as string) : f;
};
/** The seed's today is a Friday: what is recorded is dated the day before. */
const DAY = addDays(SEED_TODAY, -1);
const WEEK = canteenWeekOf(SEED_TODAY);
const REASON = { reason: "سُجّل بالخطأ" };

describe.each(parityTargets)("canteen (%s)", (_kind, make) => {
  let h: Parity;
  beforeEach(async () => {
    h = await make();
    await h.as("accountant");
  });
  afterEach(() => h.close());

  const canteen = () => h.services.canteen;
  const ryd = () => h.seed.scenarios.branches.riyadh;
  const other = () =>
    h.seed.db.branches.find((b) => b.id !== ryd() && b.archivedAt === null)!.id;
  const take = (over: Partial<CreateCanteenRevenueInput> = {}, key = newKey()) =>
    canteen().createRevenue(
      { branchId: ryd(), date: DAY, paperMinor: 35000, coinsMinor: 4250, ...over },
      key,
    );
  const buy = (over: Partial<CreateCanteenPurchaseInput> = {}, key = newKey()) =>
    canteen().createPurchase(
      { branchId: ryd(), date: DAY, amountMinor: 12000, description: "عصائر وبسكويت", ...over },
      key,
    );
  const week = (date?: string) =>
    canteen().week({ branchId: ryd(), ...(date ? { date } : {}) });

  it("starts with an empty week in the branch's currency", async () => {
    const w = await week();
    expect(w).toMatchObject({ ...WEEK, today: SEED_TODAY, revenues: [], purchases: [] });
    expect(w.branch?.id).toBe(ryd());
    expect(w.totals).toEqual([
      expect.objectContaining({ currency: w.branch?.currency, revenueMinor: 0, netMinor: 0 }),
    ]);
  });

  it("adds up paper, coins and the week's invoices", async () => {
    await take();
    await take({ date: WEEK.from, paperMinor: 0, coinsMinor: 100 });
    await buy();
    await buy({ amountMinor: 3000, description: "خبز" });
    // Another week, and another branch: neither is in this one.
    await take({ date: addDays(WEEK.from, -2) });
    await buy({ date: addDays(WEEK.from, -2) });

    const w = await week();
    expect(w.totals).toEqual([
      expect.objectContaining({
        paperMinor: 35000,
        coinsMinor: 4350,
        revenueMinor: 39350,
        purchasesMinor: 15000,
        netMinor: 24350,
        purchaseCount: 2,
      }),
    ]);
    expect(w.revenues.map((r) => r.date)).toEqual([WEEK.from, DAY]);
    expect(w.revenues[0]).toMatchObject({ canEdit: true, canCancel: true });
    expect(w.revenues[0]?.createdByName).not.toBe("");
    // The week of any of its days is the same week.
    expect((await week(addDays(WEEK.from, -2))).revenues).toHaveLength(1);

    const s = await canteen().summary({
      branchId: ryd(),
      from: addDays(WEEK.from, -2),
      to: SEED_TODAY,
    });
    expect(s.totals).toEqual([
      expect.objectContaining({ revenueMinor: 39350 + 39250, purchasesMinor: 27000, purchaseCount: 3 }),
    ]);
  });

  it("takes one revenue a day, until that one is cancelled", async () => {
    const first = await take();
    expect(await failure(take())).toEqual(["conflict", CANTEEN_DAY_TAKEN]);
    const yesterday = await take({ date: addDays(DAY, -1) });
    expect(
      await failure(
        canteen().updateRevenue(yesterday.id, { date: DAY, paperMinor: 1, coinsMinor: 0 }, newKey()),
      ),
    ).toEqual(["conflict", CANTEEN_DAY_TAKEN]);
    const cancelled = await canteen().cancelRevenue(first.id, REASON, newKey());
    expect(cancelled).toMatchObject({ status: "cancelled", cancelReason: REASON.reason });
    await take({ paperMinor: 500, coinsMinor: 0 });
    const today = (await week()).revenues.filter((r) => r.date === DAY);
    expect(today.map((r) => r.status).sort()).toEqual(["cancelled", "recorded"]);
    expect(today.find((r) => r.status === "cancelled")).toMatchObject({ canEdit: false, canCancel: false });
  });

  it("edits and cancels, each in the log, and a cancelled row is final", async () => {
    const r = await take();
    const edited = await canteen().updateRevenue(
      r.id,
      { date: DAY, paperMinor: 100, coinsMinor: 50, notes: " نقص الفكة " },
      newKey(),
    );
    expect(edited).toMatchObject({ paperMinor: 100, coinsMinor: 50, notes: "نقص الفكة" });
    const p = await buy();
    await canteen().updatePurchase(
      p.id,
      { date: DAY, amountMinor: 900, description: "ماء" },
      newKey(),
    );
    await canteen().cancelPurchase(p.id, REASON, newKey());
    for (const again of [
      canteen().cancelPurchase(p.id, REASON, newKey()),
      canteen().updatePurchase(p.id, { date: DAY, amountMinor: 1, description: "ماء" }, newKey()),
    ])
      expect(await failure(again)).toEqual(["conflict", CANTEEN_CANCELLED]);
    expect((await week()).totals[0]).toMatchObject({ purchasesMinor: 0, purchaseCount: 0, revenueMinor: 150 });

    const log = await h.probe.rows<AuditLog>("auditLogs", { entityId: p.id });
    expect(log.map((a) => a.action).sort()).toEqual([
      "canteen_purchase.cancel",
      "canteen_purchase.create",
      "canteen_purchase.update",
    ]);
    expect(log.find((a) => a.action.endsWith("update"))).toMatchObject({
      before: { amountMinor: 12000 },
      after: { amountMinor: 900 },
    });
    expect(log.find((a) => a.action.endsWith("cancel"))?.reason).toBe(REASON.reason);
  });

  it("refuses what is not a day's money or an invoice", async () => {
    expect(await code(take({ paperMinor: 0, coinsMinor: 0 }))).toBe("validation");
    expect(await code(take({ paperMinor: -5 }))).toBe("validation");
    expect(await code(buy({ amountMinor: 0 }))).toBe("validation");
    expect(await code(buy({ description: " م " }))).toBe("validation");
    const tomorrow = addDays(SEED_TODAY, 1);
    expect(await failure(take({ date: tomorrow }))).toEqual(["validation", CANTEEN_FUTURE]);
    expect(await failure(buy({ date: tomorrow }))).toEqual(["validation", CANTEEN_FUTURE]);
    // Friday, the day between two weeks: neither here nor by an edit.
    expect(await failure(take({ date: SEED_TODAY }))).toEqual(["validation", CANTEEN_FRIDAY]);
    expect(await failure(buy({ date: SEED_TODAY }))).toEqual(["validation", CANTEEN_FRIDAY]);
    expect(await code(take({ branchId: newKey() }))).toBe("not_found");
    expect(
      await code(canteen().summary({ branchId: null, from: SEED_TODAY, to: WEEK.from < SEED_TODAY ? WEEK.from : addDays(SEED_TODAY, -1) })),
    ).toBe("validation");
    expect(await h.probe.rows("canteenRevenues")).toEqual([]);
  });

  it("records once for one key", async () => {
    const key = newKey();
    const a = await buy({}, key);
    const b = await buy({}, key);
    expect(b.id).toBe(a.id);
    expect(await code(buy({ amountMinor: 1 }, key))).toBe("conflict");
    expect(await h.probe.rows("canteenPurchases")).toHaveLength(1);
  });

  it("is its own account: no cash moves and the accounting figures stay", async () => {
    const range = { branchId: ryd(), from: WEEK.from, to: SEED_TODAY };
    const before = await h.services.cash.accountingOverview(range);
    const cash = (await h.probe.rows("cashMovements")).length;
    await take();
    await buy();
    expect((await h.probe.rows("cashMovements")).length).toBe(cash);
    expect(await h.services.cash.accountingOverview(range)).toEqual(before);
  });

  it("shows nothing to the clerk, the branch manager and the others", async () => {
    const r = await take();
    for (const who of ["financeAffairs", "branchManager", "teacher", "studentAffairs"] as const) {
      await h.as(who);
      expect(await code(week())).toBe("forbidden");
      expect(await code(take({ date: addDays(SEED_TODAY, -2) }))).toBe("forbidden");
      expect(await code(canteen().cancelRevenue(r.id, REASON, newKey()))).toBe("forbidden");
    }
  });

  it("shows every branch together to who sees them all, each in its currency", async () => {
    await h.as("owner");
    await take();
    await take({ branchId: other(), paperMinor: 700, coinsMinor: 0 });
    const w = await canteen().week({ branchId: null });
    expect(w.branch).toBeNull();
    expect(new Set(w.revenues.map((r) => r.branchId))).toEqual(new Set([ryd(), other()]));
    expect((await week()).revenues).toHaveLength(1);
  });

  describe("the report (DEC-050)", () => {
    const report = (from: string, to: string, step: "day" | "month", branchId: string | null = ryd()) =>
      canteen().report({ branchId, from, to, step });
    const lastMonth = addDays(`${DAY.slice(0, 7)}-01`, -1);
    // Nothing is recorded on a Friday.
    const OLD = canteenWeekOf(lastMonth).to <= lastMonth ? canteenWeekOf(lastMonth).to : lastMonth;

    it("splits a period into days: paper, coins, purchases and the profit, without the cancelled", async () => {
      await take();
      await take({ date: WEEK.from, paperMinor: 1000, coinsMinor: 500 });
      const bill = await buy();
      const gone = await buy({ amountMinor: 999 });
      await canteen().cancelPurchase(gone.id, REASON, newKey());
      const r = await report(WEEK.from, WEEK.to, "day");
      expect(r).toMatchObject({ ...WEEK, today: SEED_TODAY, step: "day" });
      expect(r.totals).toHaveLength(1);
      const [t] = r.totals;
      expect(t).toMatchObject({
        paperMinor: 36000, coinsMinor: 4750, revenueMinor: 40750, purchasesMinor: 12000, netMinor: 28750, purchaseCount: 1,
      });
      expect(t!.rows.map((x) => [x.start, x.paperMinor, x.coinsMinor, x.purchasesMinor, x.netMinor])).toEqual([
        [WEEK.from, 1000, 500, 0, 1500],
        [DAY, 35000, 4250, 12000, 27250],
      ]);
      expect(r.purchases).toEqual([
        { id: bill.id, branchId: ryd(), date: DAY, currency: bill.currency, amountMinor: 12000, description: bill.description },
      ]);
    });

    it("adds the months of a longer period up, agreeing with the summary", async () => {
      await take();
      await take({ date: OLD, paperMinor: 700, coinsMinor: 0 });
      await buy({ date: OLD, amountMinor: 200 });
      const from = `${OLD.slice(0, 7)}-01`;
      const r = await report(from, SEED_TODAY, "month");
      expect(r.purchases).toEqual([]);
      expect(r.totals[0]!.rows.map((x) => [x.start, x.revenueMinor, x.netMinor])).toEqual([
        [from, 700, 500],
        [`${DAY.slice(0, 7)}-01`, 39250, 39250],
      ]);
      const { totals } = await canteen().summary({ branchId: ryd(), from, to: SEED_TODAY });
      expect(r.totals[0]).toMatchObject({ ...totals[0]! });
    });

    it("every branch together, or one alone; an empty period has its currency and no rows", async () => {
      await h.as("owner");
      await take();
      await take({ branchId: other(), paperMinor: 700, coinsMinor: 0 });
      const sum = (r: Awaited<ReturnType<typeof report>>) => r.totals.reduce((s, t) => s + t.revenueMinor, 0);
      expect(sum(await report(WEEK.from, WEEK.to, "day", null))).toBe(39250 + 700);
      expect(sum(await report(WEEK.from, WEEK.to, "day"))).toBe(39250);
      const empty = await report("2020-01-01", "2020-12-31", "month");
      expect(empty.totals).toEqual([expect.objectContaining({ netMinor: 0, rows: [] })]);
    });

    it("refuses a period that is not one, and who may not see the canteen", async () => {
      expect(await code(report(SEED_TODAY, WEEK.from, "day"))).toBe("validation");
      for (const who of ["financeAffairs", "branchManager", "teacher"] as const) {
        await h.as(who);
        expect(await code(report(WEEK.from, WEEK.to, "day"))).toBe("forbidden");
      }
    });
  });

  it("answers module_disabled while the canteen is off", async () => {
    await h.close();
    h = await make({ modules: ["core", "fees", "cash"] });
    await h.as("owner");
    expect(await code(week())).toBe("module_disabled");
    expect(await code(take())).toBe("module_disabled");
  });
});
