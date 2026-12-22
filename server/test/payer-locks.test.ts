/**
 * Two changes about one child at the same moment (04-transactions §0.2): every
 * money operation locks the families before the student and reads the payer
 * again under the lock. Each test holds the family's lock, lets both requests
 * queue behind it in a chosen order, and then lets go.
 */
import type pg from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { moduleRegistry } from "@/shared/modules";
import type { Id } from "@/shared/schemas";
import { parityTargets } from "@/test/parity";
import type { Parity } from "@/test/parityTypes";
import type { Fixture } from "./support/appFixture";
import { PAYER_MOVED } from "../src/services/fees/locks";
import * as fees from "../src/services/fees/write";
import { loadActor } from "../src/services/grants";
import type { Ctx } from "../src/services/setup/common";
import * as lifecycle from "../src/services/students/lifecycle";
import * as students from "../src/services/students/write";

const make = parityTargets[0]![1];

describe("locks: families, then the student", () => {
  let h: Parity;
  let f: Fixture;
  let ctx: Ctx;
  /** Error codes PostgreSQL gave the server, the ones a retry hides included. */
  let pgErrors: string[];

  beforeEach(async () => {
    h = await make();
    await h.as("owner");
    f = (h as Parity & { fixture: Fixture }).fixture;
    pgErrors = [];
    const watch = (client: pg.PoolClient) => {
      const query = client.query.bind(client) as (...a: unknown[]) => unknown;
      client.query = ((...a: unknown[]) => {
        const r = query(...a);
        if (r instanceof Promise) r.catch((e: { code?: string }) => pgErrors.push(e.code ?? "?"));
        return r;
      }) as typeof client.query;
    };
    const seen = new WeakSet<pg.PoolClient>();
    f.t.app.on("acquire", (client) => {
      if (!seen.has(client)) watch(client);
      seen.add(client);
    });
    ctx = {
      db: f.db,
      actor: await loadActor(f.db, h.seed.users.owner),
      modules: moduleRegistry.map((m) => m.key),
      now: new Date("2026-12-04T09:00:00Z"),
      requestId: null,
    };
  });
  afterEach(() => h.close());

  const key = () => crypto.randomUUID();
  const q = <T>(text: string, values: unknown[] = []) => f.t.owner.query(text, values).then((r) => r.rows as T[]);

  /** A child enrolled this year with fees on the payer's family, and the mother who may pay instead. */
  const child = async () => {
    const [r] = await q<{ studentId: Id; motherId: Id; payerId: Id; familyId: Id; enrollmentId: Id; feeItemId: Id; amount: string }>(
      `select l.student_id as "studentId", l.guardian_id as "motherId", p.guardian_id as "payerId", fa.id as "familyId",
         e.id as "enrollmentId", c.fee_item_id as "feeItemId", c.amount_minor as amount
       from student_guardians l join student_guardians p on p.student_id = l.student_id and p.is_payer
       join family_accounts fa on fa.guardian_id = p.guardian_id
       join enrollments e on e.student_id = l.student_id and e.academic_year_id = $1 and e.status = 'active'
       join charges c on c.student_id = l.student_id and c.academic_year_id = $1 and c.kind = 'fee' and c.lifecycle = 'active' and c.family_account_id = fa.id
       where l.relation = 'mother' and not l.is_payer
         and c.amount_minor + coalesce((select sum(a.amount_minor) from charge_adjustments a where a.charge_id = c.id), 0)
             > coalesce((select sum(a.amount_minor) from payment_allocations a where a.charge_id = c.id), 0)
       order by l.student_id, c.id limit 1`,
      [h.seed.scenarios.currentYear],
    );
    if (!r) throw new Error("seed: no child with a second guardian and unpaid fees");
    return r;
  };

  /** Holds the family's lock while `arrange` queues the requests, then commits. */
  const behindLock = async <T>(familyId: Id, arrange: (held: pg.PoolClient, queued: (n: number) => Promise<void>) => Promise<T>) => {
    const held = await f.t.owner.connect();
    try {
      await held.query("begin");
      await held.query("select 1 from family_accounts where id = $1 for update", [familyId]);
      const queued = async (n: number) => {
        for (let i = 0; i < 200; i++) {
          const [r] = await q<{ n: number }>(
            "select count(*)::int as n from pg_stat_activity where datname = current_database() and usename = 'tabshora_app' and wait_event_type = 'Lock'",
          );
          if ((r?.n ?? 0) >= n) return;
          await new Promise((r2) => setTimeout(r2, 25));
        }
        throw new Error(`${n} requests did not queue`);
      };
      const out = await arrange(held, queued);
      await held.query("commit");
      return out;
    } finally {
      held.release();
    }
  };

  const withdraw = (studentId: Id) =>
    lifecycle.withdraw(ctx, key(), studentId, h.seed.scenarios.currentYear, { date: "2026-12-04", reasonCode: "relocation", reasonText: "" });
  const changePayer = (studentId: Id, guardianId: Id) => fees.changePayer(ctx, key(), studentId, { guardianId, reason: "طلب ولي الأمر" });

  it("a withdrawal and then a payer change: both go through, no deadlock", async () => {
    const c = await child();
    const both = await behindLock(c.familyId, async (_held, queued) => {
      const a = withdraw(c.studentId);
      await queued(1);
      const b = changePayer(c.studentId, c.motherId);
      await queued(2);
      return { all: Promise.allSettled([a, b]) };
    });
    expect((await both.all).map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
    expect(pgErrors).not.toContain("40P01");
  });

  it("a payer change and then a withdrawal: the withdrawal sees the new family and asks to try again", async () => {
    const c = await child();
    const both = await behindLock(c.familyId, async (_held, queued) => {
      const a = changePayer(c.studentId, c.motherId);
      await queued(1);
      const b = withdraw(c.studentId);
      await queued(2);
      return { all: Promise.allSettled([a, b]) };
    });
    const [moved, left] = await both.all;
    expect(moved?.status).toBe("fulfilled");
    expect(left).toMatchObject({ status: "rejected", reason: { code: "conflict", message: PAYER_MOVED } });
    expect(pgErrors).not.toContain("40P01");
    // Tried again on what is there now, it goes through.
    await withdraw(c.studentId);
  });

  const movePayerRows = async (held: pg.PoolClient, c: { studentId: Id; motherId: Id }) => {
    await held.query("update student_guardians set is_payer = false where student_id = $1 and is_payer", [c.studentId]);
    await held.query("update student_guardians set is_payer = true where student_id = $1 and guardian_id = $2", [c.studentId, c.motherId]);
  };

  it("the fees step reads the payer again after the lock and writes nothing on the former one", async () => {
    const c = await child();
    const before = await q("select id, amount_minor from charges order by id");
    const { step } = await behindLock(c.familyId, async (held, queued) => {
      const s = fees.saveStudentFees(ctx, key(), c.studentId, {
        studentId: c.studentId,
        enrollmentId: c.enrollmentId,
        items: [{ feeItemId: c.feeItemId, amountMinor: Number(c.amount) + 100 }],
        discounts: [],
        schedule: "keep",
        scheduleLines: null,
      });
      const settled = Promise.allSettled([s]);
      await queued(1);
      await movePayerRows(held, c);
      return { step: settled };
    });
    expect((await step)[0]).toMatchObject({ status: "rejected", reason: { code: "conflict", message: PAYER_MOVED } });
    expect(await q("select id, amount_minor from charges order by id")).toEqual(before);
  });

  it("«الدافع» without a reason also waits for the family and reads the payer again", async () => {
    const c = await child();
    const { step } = await behindLock(c.familyId, async (held, queued) => {
      const settled = Promise.allSettled([students.setPayer(ctx, c.studentId, c.motherId)]);
      await queued(1);
      await movePayerRows(held, c);
      return { step: settled };
    });
    expect((await step)[0]).toMatchObject({ status: "rejected", reason: { code: "conflict", message: PAYER_MOVED } });
  });
});
