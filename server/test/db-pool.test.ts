import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createPool } from "../src/db";
import { createTestDb, type TestDb } from "./support/testDb";

/**
 * A PostgreSQL restart or an administrator kills connections under the pool.
 * Without an 'error' listener Node turns that into an uncaught exception and
 * the server process dies.
 */
let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });
afterEach(() => { vi.restoreAllMocks(); });

const pidOf = async (q: { query: (sql: string) => Promise<{ rows: { pid: number }[] }> }) =>
  (await q.query("select pg_backend_pid() pid")).rows[0]!.pid;

/** Kills the backend and waits until the pool's side has logged it. */
async function kill(pid: number, lines: string[]) {
  await t.owner.query("select pg_terminate_backend($1)", [pid]);
  await vi.waitFor(() => expect(lines.join("\n")).toContain("57P01"), { timeout: 5000 });
}

function collectErrors() {
  const lines: string[] = [];
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(" ")); });
  return lines;
}

function expectNoConnectionData(lines: string[]) {
  const url = new URL(t.appUrl);
  const all = lines.join("\n");
  expect(url.password.length).toBeGreaterThan(0);
  for (const secret of [url.password, url.username, url.host, url.pathname.slice(1)])
    expect(all).not.toContain(secret);
}

describe("the server's pool survives a killed connection", () => {
  it("an idle one: logged, not thrown, and the next query gets a new connection", async () => {
    const lines = collectErrors();
    const pool = createPool(t.appUrl, 2);
    try {
      const before = await pidOf(pool);
      expect(pool.idleCount).toBe(1);
      await kill(before, lines);
      expect(pool.totalCount).toBe(0);
      expect(await pidOf(pool)).not.toBe(before);
      expectNoConnectionData(lines);
    } finally {
      await pool.end();
    }
  });

  it("one held by a transaction, between two queries: the same", async () => {
    const lines = collectErrors();
    const pool = createPool(t.appUrl, 2);
    try {
      const held = await pool.connect();
      await held.query("begin");
      const before = await pidOf(held);
      await kill(before, lines);
      await expect(held.query("select 1")).rejects.toThrow();
      held.release();
      expect(await pidOf(pool)).not.toBe(before);
      expectNoConnectionData(lines);
    } finally {
      await pool.end();
    }
  });
});
