import type pg from "pg";
import { describe, expect, it } from "vitest";
import { createTestDb } from "./support/testDb";

/**
 * pg's pool.end() resolves before its connections have closed. Dropping the
 * database then (WITH FORCE) kills them and the 57P01 reaches the closed pool
 * as an uncaught exception: every test green, the run red.
 */
describe("the test database closes its connections before it is dropped", () => {
  for (const how of ["release", "drop"] as const)
    it(`${how}(): every connection of the three pools has ended when it returns`, async () => {
      const t = await createTestDb();
      let open = 0;
      const pools: pg.Pool[] = [t.owner, t.app, t.maintenance];
      for (const pool of pools)
        pool.on("connect", (client) => {
          open += 1;
          client.once("end", () => { open -= 1; });
        });
      await Promise.all(pools.flatMap((p) => [p.query("select 1"), p.query("select 1")]));
      expect(open).toBeGreaterThanOrEqual(3);
      await t[how]();
      expect(open).toBe(0);
      if (how === "release") await t.drop();
    });
});
