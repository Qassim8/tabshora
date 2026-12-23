import { CamelCasePlugin, Kysely, PostgresDialect, type Transaction } from "kysely";
import pg from "pg";
import type { DB } from "./types";

// Money columns are bigint (int8). pg returns them as strings; the server
// works in JS numbers and refuses anything beyond 2^53 instead of rounding
// (docs/server/01-database.md §1).
pg.types.setTypeParser(pg.types.builtins.INT8, (v: string) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new RangeError("bigint outside the safe integer range");
  return n;
});

// A `date` column is a calendar day, not an instant: it stays "YYYY-MM-DD"
// (the default parser builds a Date in the server's time zone, which can
// shift the day).
pg.types.setTypeParser(pg.types.builtins.DATE, (v: string) => v);

export type Db = Kysely<DB>;
export type Tx = Transaction<DB>;

export function createDb(pool: pg.Pool): Db {
  return new Kysely<DB>({
    dialect: new PostgresDialect({ pool }),
    plugins: [new CamelCasePlugin()],
  });
}

export function createPool(connectionString: string, max = 10): pg.Pool {
  const pool = new pg.Pool({ connectionString, max });
  // A PostgreSQL restart kills open connections. An 'error' event with no
  // listener would take the process down; the pool replaces the dead one itself.
  // Per client, because one held by a transaction is not covered by the pool's
  // event. Code and message only: the error object carries the connection data.
  pool.on("connect", (client) => {
    client.on("error", (err: Error & { code?: string }) => {
      console.error(JSON.stringify({ level: 50, msg: "database connection lost", code: err.code, error: err.message }));
    });
  });
  // Idle clients also raise it on the pool; already logged above.
  pool.on("error", () => undefined);
  return pool;
}
