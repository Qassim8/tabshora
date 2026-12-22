/**
 * «تحصيل الشهر» (DEC-032): who is late or falls due this month, the longest
 * overdue first, scoped like «تحصيل الرسوم», with «آخر تذكير» from the
 * operations log.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/shared/errors";
import type { Id } from "@/shared/schemas";
import { SEED_TODAY } from "@/mocks/seed";
import { monthBounds } from "@/shared/monthCollection";
import { parityTargets, type Parity } from "@/test/parity";

type AuditRow = { action: string; entityType: string; entityId: Id; actorId: Id };

describe.each(parityTargets)("«تحصيل الشهر» (%s)", (_kind, make) => {
  let h: Parity;
  const svc = () => h.services;
  const as = (who: Parameters<Parity["as"]>[0]) => h.as(who);
  const audits = () => h.probe.rows<AuditRow>("auditLogs");
  const load = (branchId: Id | null = null) =>
    svc().finance.monthCollection({ branchId, academicYearId: h.seed.scenarios.currentYear });

  beforeEach(async () => {
    h = await make();
    await h.as("financeAffairs");
  });
  afterEach(() => h.close());

  it("lists the families who owe now, the longest overdue first", async () => {
    await as("accountant");
    const data = await load();
    expect(data.today).toBe(SEED_TODAY);
    expect({ from: data.from, to: data.to }).toEqual(monthBounds(SEED_TODAY));
    expect(data.rows.length).toBeGreaterThan(0);
    for (const r of data.rows) {
      expect(r.askMinor).toBeGreaterThan(0);
      expect(r.late || r.thisMonthMinor > 0).toBe(true);
    }
    const late = data.rows.filter((r) => r.late);
    const dates = late.map((r) => r.oldestLateDate ?? "");
    expect(dates).toEqual([...dates].sort());
    // Everyone late comes before anyone who is only falling due.
    const firstSoon = data.rows.findIndex((r) => !r.late);
    if (firstSoon >= 0)
      expect(data.rows.slice(firstSoon).every((r) => !r.late)).toBe(true);
  });

  it("is the same people the families list calls overdue", async () => {
    await as("accountant");
    const data = await load();
    const overdue = await svc().finance.listFamilies({
      branchId: null,
      academicYearId: h.seed.scenarios.currentYear,
      filter: "overdue",
      page: 1,
      pageSize: 200,
    });
    const lateIds = new Set(
      data.rows.filter((r) => r.late).map((r) => r.familyAccountId),
    );
    expect(new Set(overdue.items.map((f) => f.familyAccountId))).toEqual(
      lateIds,
    );
  });

  it("a family without payment dates is never on the list", async () => {
    const data = await load();
    const db = h.seed.db;
    const unscheduled = db.familyAccounts
      .filter(
        (f) =>
          !db.paymentSchedules.some(
            (s) => s.familyAccountId === f.id && s.lines.length > 0,
          ),
      )
      .map((f) => f.id);
    expect(unscheduled.length).toBeGreaterThan(0);
    for (const r of data.rows)
      expect(unscheduled).not.toContain(r.familyAccountId);
  });

  it("the clerk sees her branch only; a user without fees is refused", async () => {
    const clerk = await load();
    const all = await (async () => {
      await as("accountant");
      return load();
    })();
    expect(clerk.rows.length).toBeLessThanOrEqual(all.rows.length);
    await as("teacher");
    const err: unknown = await load().then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe("forbidden");
  });

  /* ---------- recordReminder ---------- */

  it("writes «family.remind» and shows it as «آخر تذكير» with who sent it", async () => {
    const before = await load();
    const target = before.rows.find((r) => r.lastReminderAt === null);
    if (!target) throw new Error("seed: nobody without a reminder");
    const logs = (await audits()).length;
    const { at } = await svc().finance.recordReminder(target.familyAccountId, crypto.randomUUID());
    expect(await audits()).toHaveLength(logs + 1);
    const entry = (await audits()).at(-1);
    expect(entry).toMatchObject({
      action: "family.remind",
      entityType: "family_account",
      entityId: target.familyAccountId,
      actorId: h.seed.users.financeAffairs,
    });
    const after = await load();
    const row = after.rows.find((r) => r.key === target.key);
    expect(row?.lastReminderAt).toBe(at);
    expect(row?.lastReminderByName).toBeTruthy();
  });

  it("refuses a family the user cannot reach, writing nothing", async () => {
    await as("accountant");
    const all = await load();
    await as("financeAffairs");
    const mine = new Set((await load()).rows.map((r) => r.familyAccountId));
    const other = all.rows.find((r) => !mine.has(r.familyAccountId));
    if (!other) return;
    const logs = (await audits()).length;
    await expect(
      svc().finance.recordReminder(other.familyAccountId, crypto.randomUUID()),
    ).rejects.toBeInstanceOf(AppError);
    expect(await audits()).toHaveLength(logs);
  });
});
