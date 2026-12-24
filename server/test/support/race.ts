/**
 * Two requests at once, made certain: another transaction holds a row the
 * requests need, they queue behind it in a known order, and it lets go.
 */
import type pg from "pg";
import type { Id } from "@/shared/schemas";

export type Settled = PromiseSettledResult<unknown>[];

export const outcome = (all: Settled) => ({
  ok: all.filter((r) => r.status === "fulfilled").length,
  codes: all.flatMap((r) => (r.status === "rejected" ? [(r.reason as { code: string }).code] : [])),
});

export function races(raw: () => pg.Pool) {
  /** Until this many requests wait on a lock in this database. */
  const blocked = async (n: number) => {
    const waiting = "select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'";
    for (let i = 0; i < 400; i++) {
      if (((await raw().query<{ n: number }>(waiting)).rows[0]?.n ?? 0) >= n) return;
      await new Promise((done) => setTimeout(done, 25));
    }
    throw new Error("the requests never waited on a lock");
  };
  /** `run` gives its promise inside an object: awaited, it would wait for a row still held. */
  const holding = async (sql: string, id: Id, run: (c: pg.PoolClient) => Promise<{ all: Promise<Settled> }>) => {
    const holder = await raw().connect();
    try {
      await holder.query("begin");
      await holder.query(sql, [id]);
      const { all } = await run(holder);
      await holder.query("commit");
      return await all;
    } finally {
      // Harmless after the commit; lets the requests go when a check failed.
      await holder.query("rollback");
      holder.release();
    }
  };
  return {
    blocked,
    /** Starts the requests while the row is held, does `during` in the holder, and lets them go together. */
    together: (sql: string, id: Id, start: () => Promise<unknown>[], during?: (c: pg.PoolClient) => Promise<unknown>) =>
      holding(sql, id, async (holder) => {
        const calls = start();
        const all = Promise.allSettled(calls);
        await blocked(calls.length);
        await during?.(holder);
        return { all };
      }),
    /** The same, but each request is waiting before the next starts: they get the row in this order. */
    inTurn: (sql: string, id: Id, starts: (() => Promise<unknown>)[]) =>
      holding(sql, id, async () => {
        const calls: Promise<unknown>[] = [];
        for (const start of starts) {
          const call = start();
          call.catch(() => undefined);
          calls.push(call);
          await blocked(calls.length);
        }
        return { all: Promise.allSettled(calls) };
      }),
  };
}
