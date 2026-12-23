/**
 * How long «تحصيل الرسوم» and «تحصيل الشهر» take in a school of 1000 families
 * (B3-3, goal: under 300 ms), through the whole server: the request, the
 * session, the queries and the answer. Run by hand: `npm run bench`.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { parityTargets } from "@/test/parity";
import type { Parity } from "@/test/parityTypes";
import { addBigSchool } from "../support/bigSchool";

const GOAL_MS = 300;
const RUNS = 12;
/** Slow lists run fewer times: three measured runs at least. */
const BUDGET_MS = 4000;

describe("1000 families", () => {
  let h: Parity & { rawPool: pg.Pool };
  const table: Record<string, { median: number; worst: number }> = {};
  beforeAll(async () => {
    h = (await parityTargets[0]![1]()) as typeof h;
    console.log(await addBigSchool(h.rawPool, h.seed, 1000));
    await h.as("owner");
  }, 300_000);
  afterAll(async () => {
    console.table(table);
    await h.close();
  });

  const all = () => ({ academicYearId: h.seed.scenarios.currentYear, branchId: null });
  const list = (over: Record<string, unknown> = {}) => () => h.services.finance.listFamilies({ ...all(), ...over } as never);
  it.each<[string, () => () => Promise<unknown>]>([
    ["families: first page", () => list()],
    ["families: overdue, largest first", () => list({ filter: "overdue", sortBy: "overdue", sortDir: "desc" })],
    ["families: owing, page 10", () => list({ filter: "remaining", sortBy: "remaining", sortDir: "desc", page: 10 })],
    ["families: paid", () => list({ filter: "paid" })],
    ["families: no dates", () => list({ filter: "no_schedule" })],
    ["families: search a name", () => list({ search: "محمد الأمين" })],
    ["families: search a phone", () => list({ search: "0510000123" })],
    ["families: one branch", () => list({ branchId: h.seed.scenarios.branches.riyadh, filter: "overdue" })],
    ["families: counts", () => () => h.services.finance.countFamilies(all())],
    ["families: counts of a search", () => () => h.services.finance.countFamilies({ ...all(), search: "محمد" })],
    ["month: all branches", () => () => h.services.finance.monthCollection(all())],
    ["month: one branch", () => () => h.services.finance.monthCollection({ ...all(), branchId: h.seed.scenarios.branches.riyadh })],
  ])("%s", async (name, make) => {
    const run = make();
    const times: number[] = [];
    const began = performance.now();
    for (let i = 0; i < RUNS && (i < 5 || performance.now() - began < BUDGET_MS); i++) {
      const start = performance.now();
      await run();
      times.push(performance.now() - start);
    }
    // The first runs warm the code and the cache.
    const warm = times.slice(2).sort((a, b) => a - b);
    const [median, worst] = [warm[Math.floor(warm.length / 2)]!, warm.at(-1)!];
    table[name] = { median: Math.round(median), worst: Math.round(worst) };
    if (!process.env.BENCH_MEASURE_ONLY) expect(median).toBeLessThan(GOAL_MS);
  });
});
