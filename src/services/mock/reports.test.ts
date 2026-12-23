/**
 * The reports (DEC-031) through the mock services, so the rights are the
 * ones the server will enforce: periods, collected against due, expenses by
 * category, the cash-basis net, discounts and oversight events.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { CreatePaymentInput, Id } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { resetDb } from "@/mocks/db";
import { SEED_NOW, SEED_TODAY, type Seed } from "@/mocks/seed";
import type { MockDb } from "@/mocks/types";
import { addDays } from "@/shared/dates";
import { reportPeriod } from "@/shared/reports";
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
const month = () => reportPeriod("month", SEED_TODAY);
const ryd = () => seed.scenarios.branches.riyadh;
const range = () => {
  const { from, to } = month();
  return { from, to };
};

beforeEach(() => {
  seed = resetDb("all");
  db = seed.db;
  as("owner");
});

const rejection = async (p: Promise<unknown>) => {
  const err: unknown = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  return err as AppError;
};

const rydBox = () => {
  const b = db.cashboxes.find((c) => c.branchId === ryd());
  if (!b) throw new Error("no cashbox");
  return b;
};
const cashPayment = (amountMinor: number): CreatePaymentInput => ({
  idempotencyKey: crypto.randomUUID(),
  familyAccountId: seed.scenarios.families.threeKids,
  cashboxId: rydBox().id,
  currency: rydBox().currency,
  receivedOn: SEED_TODAY,
  notes: null,
  approve: true,
  lines: [
    {
      method: "cash",
      currency: rydBox().currency,
      amountMinor,
      reference: null,
      attachmentId: null,
    },
  ],
  totalMinor: amountMinor,
});
const rydRow = async (params = { branchId: null as Id | null, ...range() }) => {
  const r = await svc.reports.periodReport(params);
  const row = r.collection.rows.find((x) => x.branchId === ryd());
  if (!row) throw new Error("no row");
  return { report: r, row };
};

describe("collected against due", () => {
  it("one row per branch, with totals per currency, for the school's own today", async () => {
    const { report } = await rydRow();
    expect(report.context).toMatchObject({
      from: "2026-12-01",
      to: "2026-12-31",
      asOf: SEED_TODAY,
      generatedOn: SEED_TODAY,
      branchLabel: "كل الفروع",
    });
    expect(report.collection.rows.map((r) => r.branchId).sort()).toEqual(
      Object.values(seed.scenarios.branches).sort(),
    );
    const sar = report.collection.totals.find((t) => t.currency === rydBox().currency);
    const rows = report.collection.rows.filter((r) => r.currency === sar?.currency);
    expect(sar?.collectedMinor).toBe(rows.reduce((s, r) => s + r.collectedMinor, 0));
    for (const r of report.collection.rows)
      expect(r.differenceMinor).toBe(r.dueMinor - r.collectedMinor);
  });

  it("a new receipt raises the branch's collected by its amount; cancelling takes it back today", async () => {
    const before = (await rydRow()).row.collectedMinor;
    const p = await svc.finance.createPayment(cashPayment(12_345));
    expect((await rydRow()).row.collectedMinor).toBe(before + 12_345);
    await svc.finance.cancelPayment(p.id, { reason: "خطأ في المبلغ" }, crypto.randomUUID());
    expect((await rydRow()).row.collectedMinor).toBe(before);
  });

  it("an earlier month does not see today's receipt", async () => {
    const nov = reportPeriod("month", "2026-11-15");
    const base = { branchId: null, from: nov.from, to: nov.to };
    const before = (await rydRow(base)).row.collectedMinor;
    await svc.finance.createPayment(cashPayment(5_000));
    expect((await rydRow(base)).row.collectedMinor).toBe(before);
  });

  it("filters by branch, and a custom period must make sense", async () => {
    const r = await svc.reports.periodReport({ branchId: ryd(), ...range() });
    expect(r.collection.rows).toHaveLength(1);
    expect(r.context.branchLabel).toBe(
      db.branches.find((b) => b.id === ryd())?.name,
    );
    expect(
      (await rejection(svc.reports.periodReport({ branchId: null, from: "2026-12-10", to: "2026-12-01" })))
        .message,
    ).toBe("تاريخ البداية بعد تاريخ النهاية");
  });

  it("arrears are cumulative to the period's end, not just the month's", async () => {
    // A past period reads its own end: the family behind its schedule then.
    const past = await svc.reports.periodReport({
      branchId: null,
      from: "2026-09-01",
      to: "2026-09-30",
    });
    expect(past.context.asOf).toBe("2026-09-30");
    const now = await svc.reports.periodReport({ branchId: null, ...range() });
    const total = (r: typeof now) =>
      r.collection.rows.reduce((s, x) => s + x.arrearsMinor, 0);
    expect(total(now)).toBeGreaterThan(0);
    expect(total(now)).not.toBe(total(past));
  });
});

describe("expenses by category and the cash-basis net", () => {
  it("shows each category with its share, and the net is collected − expenses", async () => {
    const cat = (name: string) =>
      db.expenseCategories.find((c) => c.name === name)?.id ?? "";
    const before = await svc.reports.periodReport({ branchId: ryd(), ...range() });
    await svc.cash.createExpense({
      cashboxId: rydBox().id,
      categoryId: cat("إيجار"),
      amountMinor: 20_000,
      description: "إيجار ديسمبر",
      date: SEED_TODAY,
    }, crypto.randomUUID());
    await svc.cash.createExpense({
      cashboxId: rydBox().id,
      categoryId: cat("قرطاسية"),
      amountMinor: 5_000,
      description: "أقلام",
      date: SEED_TODAY,
      method: "bank_transfer",
    }, crypto.randomUUID());
    const r = await svc.reports.periodReport({ branchId: ryd(), ...range() });
    const b = r.expenses[0];
    const prev = before.expenses[0]?.totalMinor ?? 0;
    expect(b?.totalMinor).toBe(prev + 25_000);
    expect(b?.slices.find((s) => s.name === "إيجار")?.amountMinor).toBeGreaterThanOrEqual(20_000);
    expect(b?.slices.reduce((s, x) => s + x.percent, 0)).toBeGreaterThan(99);
    const net = r.net.rows[0];
    expect(net?.netMinor).toBe((net?.collectedMinor ?? 0) - (net?.spentMinor ?? 0));
    expect(net?.spentMinor).toBe(b?.totalMinor);
  });

  it("cancelling an expense takes it out of the same month", async () => {
    const e = await svc.cash.createExpense({
      cashboxId: rydBox().id,
      categoryId: db.expenseCategories[0]?.id ?? "",
      amountMinor: 7_000,
      description: "مصروف للإلغاء",
      date: SEED_TODAY,
    }, crypto.randomUUID());
    const base = (await svc.reports.periodReport({ branchId: ryd(), ...range() })).net.rows[0]
      ?.spentMinor;
    await svc.cash.cancelExpense(e.id, { reason: "سُجّل بالخطأ" }, crypto.randomUUID());
    const after = (await svc.reports.periodReport({ branchId: ryd(), ...range() })).net.rows[0]
      ?.spentMinor;
    expect((base ?? 0) - (after ?? 0)).toBe(7_000);
  });
});

describe("who may see what", () => {
  it("a branch manager sees only the branch, and the accountant both of theirs", async () => {
    as("branchManager");
    const mine = await svc.reports.periodReport({ branchId: null, ...range() });
    expect(mine.collection.rows.map((r) => r.branchId)).toEqual([ryd()]);
    as("accountant");
    const acc = await svc.reports.periodReport({ branchId: null, ...range() });
    expect(acc.collection.rows.map((r) => r.branchId).sort()).toEqual(
      [ryd(), seed.scenarios.branches.jeddah].sort(),
    );
  });

  it("the finance clerk reads the financial reports of their branch, and the oversight reports stay with the owner and the accountant (DEC-032)", async () => {
    as("financeAffairs");
    const mine = await svc.reports.periodReport({ branchId: null, ...range() });
    expect(mine.collection.rows.map((r) => r.branchId)).toEqual([ryd()]);
    expect((await rejection(svc.reports.oversight({ branchId: null, userId: null, ...range() }))).code).toBe("forbidden");
    expect((await rejection(svc.reports.discounts({ branchId: null, userId: null, ...range() }))).code).toBe("forbidden");
    as("studentAffairs");
    expect((await rejection(svc.reports.periodReport({ branchId: null, ...range() }))).code).toBe("forbidden");
    as("branchManager");
    expect((await rejection(svc.reports.discounts({ branchId: null, userId: null, ...range() }))).code).toBe("forbidden");
    as("accountant");
    await svc.reports.discounts({ branchId: null, userId: null, ...range() });
    as("owner");
    await svc.reports.oversight({ branchId: null, userId: null, ...range() });
  });
});

describe("discounts report", () => {
  const firstCharge = () => {
    const c = db.charges.find(
      (x) =>
        x.familyAccountId === seed.scenarios.families.fourKids &&
        x.academicYearId === seed.scenarios.currentYear &&
        x.lifecycle === "active" &&
        x.kind === "fee",
    );
    if (!c) throw new Error("no charge");
    return c;
  };

  it("lists a new discount with who granted it, its share of the fee, and totals per person and kind", async () => {
    const c = firstCharge();
    as("accountant");
    await svc.finance.addDiscount({
      chargeId: c.id,
      kind: "manual",
      inputMode: "percent",
      amountMinor: null,
      percent: 10,
      presetId: null,
      reason: "ظرف خاص بالأسرة",
    }, crypto.randomUUID());
    as("owner");
    const r = await svc.reports.discounts({ branchId: null, userId: null, ...range() });
    const row = r.rows.find((x) => x.reason === "ظرف خاص بالأسرة");
    expect(row).toMatchObject({
      kind: "manual",
      percentOfFees: 10,
      fromPreset: false,
      grantedById: seed.users.accountant,
      familyAccountId: seed.scenarios.families.fourKids,
    });
    expect(row?.amountMinor).toBeGreaterThan(0);
    expect(r.byGrantor.some((g) => g.key === seed.users.accountant && g.count >= 1)).toBe(true);
    expect(r.byKind.some((g) => g.key === "manual")).toBe(true);
    expect(r.people.some((p) => p.id === seed.users.accountant)).toBe(true);

    const mine = await svc.reports.discounts({
      branchId: null,
      userId: seed.users.accountant,
      ...range(),
    });
    expect(mine.rows.every((x) => x.grantedById === seed.users.accountant)).toBe(true);
    const nobody = await svc.reports.discounts({
      branchId: null,
      userId: seed.users.owner,
      ...range(),
    });
    expect(nobody.rows.filter((x) => x.reason === "ظرف خاص بالأسرة")).toEqual([]);
    // The people list does not shrink with the filter.
    expect(nobody.people.length).toBe(r.people.length);
  });

  it("a cancelled discount leaves the report", async () => {
    const c = firstCharge();
    as("accountant");
    const d = await svc.finance.addDiscount(
      { chargeId: c.id, kind: "manual", inputMode: "amount", amountMinor: 1000, percent: null, presetId: null, reason: "مُنح خطأً" },
      crypto.randomUUID(),
    );
    const read = () => svc.reports.discounts({ branchId: null, userId: null, ...range() });
    const before = await read();
    await svc.finance.cancelDiscount(d.id, { reason: "إلغاء" }, crypto.randomUUID());
    const after = await read();
    expect(after.rows).toHaveLength(before.rows.length - 1);
    expect(after.rows.some((x) => x.reason === "مُنح خطأً" || x.reason === "إلغاء")).toBe(false);
  });

  it("a late fee or a payer transfer is not a discount", async () => {
    const r = await svc.reports.discounts({
      branchId: null,
      userId: null,
      from: addDays(SEED_TODAY, -400),
      to: SEED_TODAY,
    });
    expect(r.rows.every((x) => x.amountMinor > 0)).toBe(true);
    expect(r.rows.some((x) => x.kind === ("late_fee" as string))).toBe(false);
    expect(r.rows.some((x) => x.kind === ("payer_transfer" as string))).toBe(false);
  });
});

describe("oversight report", () => {
  it("tells a cancellation after the closing from an ordinary one, with a link to the family and receipt", async () => {
    as("accountant");
    const old = db.payments.find(
      (p) =>
        p.status === "approved" &&
        p.cashboxId === rydBox().id &&
        p.receivedOn < addDays(SEED_TODAY, -1) &&
        db.paymentLines.some((l) => l.paymentId === p.id && l.method === "cash"),
    );
    if (!old) throw new Error("no old receipt");
    await svc.finance.cancelPayment(old.id, { reason: "إيصال مكرر" }, crypto.randomUUID());
    const fresh = await svc.finance.createPayment(cashPayment(1_000));
    await svc.finance.cancelPayment(fresh.id, { reason: "خطأ في المبلغ" }, crypto.randomUUID());

    const r = await svc.reports.oversight({ branchId: ryd(), userId: null, ...range() });
    const closedOne = r.events.find((e) => e.link.paymentId === old.id);
    const openOne = r.events.find((e) => e.link.paymentId === fresh.id);
    expect(closedOne).toMatchObject({
      kind: "receipt_cancelled",
      afterClosing: true,
      reason: "إيصال مكرر",
      actorId: seed.users.accountant,
    });
    expect(closedOne?.link.familyAccountId).toBe(old.familyAccountId);
    expect(openOne).toMatchObject({ kind: "receipt_cancelled", afterClosing: false });
    expect(r.counts.find((c) => c.kind === "receipt_cancelled")?.count).toBeGreaterThanOrEqual(2);
    // Newest first.
    const ats = r.events.map((e) => e.at);
    expect([...ats].sort().reverse()).toEqual(ats);
  });

  it("filters by person and by period", async () => {
    as("financeAffairs");
    const p = await svc.finance.createPayment(cashPayment(1_000));
    await svc.finance.cancelPayment(p.id, { reason: "خطأ في المبلغ" }, crypto.randomUUID());
    as("owner");
    const mine = await svc.reports.oversight({
      branchId: null,
      userId: seed.users.financeAffairs,
      ...range(),
    });
    expect(mine.events.length).toBeGreaterThan(0);
    expect(mine.events.every((e) => e.actorId === seed.users.financeAffairs)).toBe(true);
    const old = await svc.reports.oversight({
      branchId: null,
      userId: seed.users.financeAffairs,
      from: "2025-01-01",
      to: "2025-01-31",
    });
    expect(old.events).toEqual([]);
  });

  it("the seed's cash differences and reopened day are in the log", async () => {
    const r = await svc.reports.oversight({
      branchId: null,
      userId: null,
      from: "2026-01-01",
      to: SEED_TODAY,
    });
    const kinds = new Set(r.events.map((e) => e.kind));
    expect(kinds.has("cash_shortage") || kinds.has("cash_surplus")).toBe(true);
    expect(kinds.has("day_reopened")).toBe(true);
    for (const e of r.events.filter((x) => x.kind.startsWith("cash_")))
      expect(e.link.cashboxId).not.toBeNull();
  });
});

describe("the owner's home", () => {
  it("today, the month against due, the arrears and each branch's cash", async () => {
    const before = await svc.reports.ownerHome({ branchId: null });
    expect(before.today).toBe(SEED_TODAY);
    const cur = before.collection[0];
    expect(cur?.arrearsMinor).toBeGreaterThan(0);
    expect(before.cash.length).toBe(Object.keys(seed.scenarios.branches).length);
    const ryCash = before.cash.find((c) => c.branchId === ryd());
    expect(ryCash?.unclosedDays.length).toBe(1);
    expect(ryCash?.todayClosed).toBe(false);

    await svc.finance.createPayment(cashPayment(4_000));
    const after = await svc.reports.ownerHome({ branchId: null });
    const sar = (h: typeof after) =>
      h.collection.find((c) => c.currency === rydBox().currency);
    expect(
      (sar(after)?.collectedTodayMinor ?? 0) - (sar(before)?.collectedTodayMinor ?? 0),
    ).toBe(4_000);
  });

  it("a branch manager sees only the branch and no oversight events", async () => {
    as("branchManager");
    const h = await svc.reports.ownerHome({ branchId: null });
    expect(h.cash.map((c) => c.branchId)).toEqual([ryd()]);
    expect(h.events).toEqual([]);
    as("owner");
    expect((await svc.reports.ownerHome({ branchId: null })).events.length).toBeLessThanOrEqual(5);
  });

  it("is refused to those without reports, and shows the finance clerk no oversight events", async () => {
    as("studentAffairs");
    expect((await rejection(svc.reports.ownerHome({ branchId: null }))).code).toBe("forbidden");
    as("financeAffairs");
    const h = await svc.reports.ownerHome({ branchId: null });
    expect(h.cash.map((c) => c.branchId)).toEqual([ryd()]);
    expect(h.events).toEqual([]);
  });
});
