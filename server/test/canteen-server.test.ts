/** What only the real database can show about the canteen (DEC-049). */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { CANTEEN_DAY_TAKEN } from "@/shared/canteen";
import { addDays } from "@/shared/dates";
import { AppError } from "@/shared/errors";
import { SYSTEM_ROLES } from "@/shared/roles";
import { SEED_TODAY } from "@/mocks/seed";
import { createDb } from "../src/db";
import { seedSystemRoles } from "../src/db/systemRoles";
import { parityTargets, type Parity } from "./support/parityHttp";
import { createTestDb } from "./support/testDb";

describe("canteen in PostgreSQL", () => {
  let h: Parity & { rawPool: pg.Pool };
  beforeEach(async () => {
    h = (await parityTargets[0]![1]()) as Parity & { rawPool: pg.Pool };
    await h.as("owner");
  });
  afterEach(() => h.close());

  it("two people entering the same day at once: one is told to edit it", async () => {
    const input = { branchId: h.seed.scenarios.branches.riyadh, date: addDays(SEED_TODAY, -1), paperMinor: 100, coinsMinor: 5 };
    const out = await Promise.allSettled(
      Array.from({ length: 4 }, () => h.services.canteen.createRevenue(input, crypto.randomUUID())),
    );
    expect(out.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of out)
      if (r.status === "rejected") {
        expect(r.reason).toBeInstanceOf(AppError);
        expect((r.reason as AppError).message).toBe(CANTEEN_DAY_TAKEN);
      }
    expect((await h.rawPool.query("select 1 from canteen_revenues")).rowCount).toBe(1);
  });

  it("the application's role cannot delete the rows", async () => {
    const { rows } = await h.rawPool.query<{ t: string; ok: boolean }>(
      `select t, has_table_privilege('tabshora_app', t, 'DELETE') as ok
       from unnest(array['canteen_revenues','canteen_purchases']) t`,
    );
    expect(rows.map((r) => r.ok)).toEqual([false, false]);
  });
});

it("a school already running gets the canteen's permissions from the migrations", async () => {
  const chain = ["20261224120000_canteen", "20261224130000_canteen_roles", "20261224140000_no_cash_closing"].map((name) => {
    const file = fs.readFileSync(path.resolve(import.meta.dirname, `../migrations/${name}.sql`), "utf8");
    const [up, down] = file.split("-- migrate:down");
    return { up: up!, down: down! };
  });
  const t = await createTestDb();
  try {
    await seedSystemRoles(createDb(t.owner));
    for (const m of chain.toReversed()) await t.owner.query(m.down);
    expect((await t.owner.query("select 1 from permissions where resource = 'canteen'")).rowCount).toBe(0);
    for (const m of chain) await t.owner.query(m.up);
    const { rows } = await t.owner.query<{ k: string }>(
      "select r.key || ':' || p.action as k from permissions p join roles r on r.id = p.role_id where p.resource = 'canteen'",
    );
    const wanted = SYSTEM_ROLES.flatMap((r) =>
      r.grants.filter(([res]) => res === "canteen").flatMap(([, actions]) => actions.map((a) => `${r.key}:${a}`)),
    );
    expect(rows.map((r) => r.k).sort()).toEqual(wanted.sort());
  } finally {
    await t.drop();
  }
});
