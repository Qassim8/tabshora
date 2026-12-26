/**
 * «تحصيل الرسوم» and «تحصيل الشهر» are filtered, counted and sorted in SQL
 * (B3-3) while their figures belong to shared/finance.ts: here each family of
 * a large school is worked out both ways, on several days, and must agree.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "kysely";
import type pg from "pg";
import { SEED_TODAY } from "@/mocks/seed";
import { familyStanding, yearNetPaid } from "@/shared/finance";
import { familySearch, matchesFamilyFilter } from "@/shared/familyReadModels";
import { monthBounds, monthDue, monthRow } from "@/shared/monthCollection";
import type { AccessFilter } from "@/shared/permissions";
import type { FamilyFilter, FamilyListItem, Id, IsoDate } from "@/shared/schemas";
import { parityTargets } from "@/test/parity";
import type { Parity } from "@/test/parityTypes";
import { createDb, type Db } from "../src/db";
import { familyCounts, familyPage, familyRowsSql, monthFacts } from "../src/services/fees/collectionSql";
import { ledgerOfLoaded, loadFamilies, sees, summariesOf, type LoadedFamily } from "../src/services/fees/families";
import { addBigSchool } from "./support/bigSchool";

const FILTERS: (FamilyFilter | undefined)[] = [undefined, "overdue", "remaining", "paid", "no_schedule"];
const DAYS: IsoDate[] = ["2026-01-01", "2026-10-15", SEED_TODAY, "2027-02-28", "2027-12-31"];

describe("the collection lists, in SQL and by the shared rules", () => {
  let h: Parity & { rawPool: pg.Pool };
  let db: Db;
  let loaded: LoadedFamily[];
  const year = () => h.seed.scenarios.currentYear;
  const riyadh = () => h.seed.scenarios.branches.riyadh;
  const jeddah = () => h.seed.scenarios.branches.jeddah;
  const everyone = { all: true } as AccessFilter;
  const only = (...branches: Id[]): AccessFilter => ({ all: false, branchIds: new Set(branches), sectionIds: new Set(), routeIds: new Set() }) as AccessFilter;

  beforeAll(async () => {
    h = (await parityTargets[0]![1]()) as typeof h;
    await addBigSchool(h.rawPool, h.seed, 250);
    db = createDb(h.rawPool);
    loaded = await loadFamilies(db, (await db.selectFrom("familyAccounts").select("id").execute()).map((x) => x.id));
  }, 120_000);
  afterAll(() => h.close());

  /** The list as it was worked out in memory. */
  const expected = (f: AccessFilter, branchId: Id | null, asOf: IsoDate) =>
    loaded.filter((x) => sees(f, x)).flatMap((x) => {
      const places = [...x.enrollments, ...x.charges].filter((p) => p.academicYearId === year());
      if (!places.some((p) => branchId === null || p.branchId === branchId)) return [];
      const summaries = summariesOf(x, asOf, year());
      return [{ x, row: { summaries, standing: familyStanding(summaries), hasSchedule: summaries.some((s) => s.hasSchedule) } as FamilyListItem }];
    });
  const sum = (r: FamilyListItem, key: "remainingMinor" | "overdueMinor") => r.summaries.reduce((s, y) => s + y[key], 0);

  it("the school has every kind of family, so agreeing says something", () => {
    const rows = expected(everyone, null, SEED_TODAY).map((e) => e.row);
    for (const f of FILTERS) expect(rows.filter((r) => matchesFamilyFilter(r, f)).length, String(f)).toBeGreaterThan(5);
    const adjusted = loaded.flatMap((x) => x.adjustments);
    expect(adjusted.some((a) => a.reversesAdjustmentId)).toBe(true);
    expect(loaded.some((x) => x.money.allocations.some((a) => a.amountMinor < 0))).toBe(true);
    expect(loaded.some((x) => x.charges.some((c) => c.lifecycle === "cancelled"))).toBe(true);
    // Dates agreed for more than what is required now, overdue with something still to come.
    expect(expected(everyone, null, "2027-12-31").some(({ x, row }) => row.standing === "overdue" && x.schedules.some((s) =>
      s.lines.reduce((sum, l) => sum + l.amountMinor, 0) > (row.summaries[0]?.netMinor ?? 0)))).toBe(true);
  });

  it.each(DAYS)("remaining, late and standing of each family, on %s", async (asOf) => {
    const q = { f: everyone, yearId: year(), branchId: null, search: "", asOf };
    const { rows } = await sql<{ id: Id; remaining: string; overdue: string; standing: string }>`
      ${familyRowsSql(q)} select id, remaining, overdue, standing from rows order by id`.execute(db);
    const want = expected(everyone, null, asOf)
      .map(({ x, row }) => ({ id: x.account.id, remaining: sum(row, "remainingMinor"), overdue: sum(row, "overdueMinor"), standing: row.standing as string }))
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    expect(rows.map((r) => ({ ...r, remaining: Number(r.remaining), overdue: Number(r.overdue) }))).toEqual(want);
  });

  it.each([
    ["the whole school", () => everyone, () => null],
    ["one branch chosen", () => everyone, () => riyadh()],
    ["a collector of one branch", () => only(jeddah()), () => null],
    ["a collector who chose another branch", () => only(jeddah()), () => riyadh()],
  ])("each filter, its count and the order of its pages: %s", async (_who, who, branch) => {
    const q = { f: who(), yearId: year(), branchId: branch(), search: "", asOf: SEED_TODAY };
    const all = expected(who(), branch(), SEED_TODAY);
    const count = (f?: FamilyFilter) => all.filter((e) => matchesFamilyFilter(e.row, f)).length;
    expect(await familyCounts(db, q)).toEqual({ all: count(), overdue: count("overdue"), remaining: count("remaining"), paid: count("paid") });
    const compare: Record<string, (a: (typeof all)[number], b: (typeof all)[number]) => number> = {
      guardianName: (a, b) => a.x.guardian.fullName.localeCompare(b.x.guardian.fullName, "ar"),
      remaining: (a, b) => sum(a.row, "remainingMinor") - sum(b.row, "remainingMinor"),
      overdue: (a, b) => sum(a.row, "overdueMinor") - sum(b.row, "overdueMinor"),
    };
    for (const filter of FILTERS)
      for (const sortBy of ["guardianName", "remaining", "overdue"])
        for (const sortDir of ["asc", "desc"] as const) {
          const want = all.filter((e) => matchesFamilyFilter(e.row, filter))
            .sort((a, b) => (sortDir === "desc" ? -1 : 1) * compare[sortBy]!(a, b)).map((e) => e.x.account.id);
          const page = await familyPage(db, { ...q, filter, sortBy, sortDir, page: 2, pageSize: 7 });
          expect(page, `${filter} ${sortBy} ${sortDir}`).toEqual({ ids: want.slice(7, 14), total: want.length });
        }
  });

  it.each(["محمد", "الامين محمد", "أم سارة", "0510000012", "٠٥٢٠٠٠٠٠١", "BIG-12", "big-3-", "P-00003", "٣", "05", "؟", "لا أحد بهذا الاسم"])("a search finds the same families: %s", async (search) => {
    const students = await db.selectFrom("students").select(["id", "fullName", "studentNumber"]).execute();
    const links = await db.selectFrom("studentGuardians as l").innerJoin("guardians as g", "g.id", "l.guardianId")
      .select(["l.studentId", "l.guardianId", "l.relation", "g.fullName", "g.phone", "g.altPhone"]).execute();
    const want = expected(everyone, null, SEED_TODAY).filter(({ x }) =>
      familySearch(search, { ...x.guardian, payerNumber: x.account.payerNumber }, students.filter((s) => x.kidIds.has(s.id)).map((s) => ({ ...s, fullName: s.fullName ?? "" })),
        links.filter((l) => x.kidIds.has(l.studentId) && l.guardianId !== x.guardian.id) as never).hit);
    const page = await familyPage(db, { f: everyone, yearId: year(), branchId: null, search, asOf: SEED_TODAY, page: 1, pageSize: 1000 });
    expect([...page.ids].sort()).toEqual(want.map(({ x }) => x.account.id).sort());
  });

  it("the last reminder of each family on the month's list, and who sent it", async () => {
    const { rows } = await h.rawPool.query<{ id: Id; last: Date; n: number }>(
      "select entity_id as id, max(at) as last, count(*)::int as n from audit_logs where action = 'family.remind' group by 1",
    );
    const last = new Map(rows.map((r) => [r.id, r.last.toISOString()]));
    const facts = await monthFacts(db, { f: everyone, yearId: year(), branchId: null, asOf: SEED_TODAY, to: monthBounds(SEED_TODAY).to });
    for (const x of facts) expect(x.remindedAt?.toISOString() ?? null).toBe(last.get(x.familyAccountId) ?? null);
    expect(facts.some((x) => rows.some((r) => r.id === x.familyAccountId && r.n > 1) && x.remindedBy !== null)).toBe(true);
  });

  it.each(DAYS)("who is on the month's list and what they owe, on %s", async (asOf) => {
    for (const [f, branchId] of [[everyone, null], [everyone, riyadh()], [only(jeddah()), null]] as const) {
      const want = loaded.filter((x) => sees(f, x) && (branchId === null || x.branches.has(branchId))).flatMap((x) =>
        x.schedules.filter((s) => s.academicYearId === year()).flatMap((s) => {
          const { netMinor, paidMinor } = yearNetPaid(ledgerOfLoaded(x), year(), s.currency, asOf);
          const due = monthDue(s.lines, netMinor, paidMinor, asOf);
          return due.lateMinor > 0 || due.thisMonthMinor > 0
            ? [{ id: x.account.id, currency: s.currency, due, children: x.enrollments.filter((e) => e.academicYearId === year() && e.status === "active").length }]
            : [];
        }),
      );
      const facts = await monthFacts(db, { f, yearId: year(), branchId, asOf, to: monthBounds(asOf).to });
      const got = facts.map((x) => ({ id: x.familyAccountId, currency: x.currency, due: monthDue(x.lines, x.netMinor, x.paidMinor, asOf), children: x.childrenCount }));
      const order = (a: { id: string; currency: string }, b: typeof a) => (a.id + a.currency < b.id + b.currency ? -1 : 1);
      expect(got.sort(order)).toEqual(want.sort(order));
      for (const x of facts)
        expect(monthRow({ ...x, due: monthDue(x.lines, x.netMinor, x.paidMinor, asOf), lastReminderAt: null, lastReminderByName: null })).not.toBeNull();
    }
  });
});
