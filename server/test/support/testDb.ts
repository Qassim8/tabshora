import crypto from "node:crypto";
import pg from "pg";
import { inject } from "vitest";

export type TestDb = {
  name: string;
  /** Superuser: for fixtures and for checking what the app role may not do. */
  owner: pg.Pool;
  /** The application role (tabshora_app): what the server really runs as. */
  app: pg.Pool;
  appUrl: string;
  /** The maintenance role (tabshora_maintenance): retention deletes only. */
  maintenance: pg.Pool;
  drop: () => Promise<void>;
  /** Closes the pools but keeps the database, to use it as a template. */
  release: () => Promise<void>;
};

const urlFor = (base: string, db: string, user?: string, password?: string) => {
  const u = new URL(base);
  u.pathname = `/${db}`;
  if (user) {
    u.username = user;
    u.password = password ?? "";
  }
  return u.toString();
};

/**
 * Returns the pool's closer. pg's `end()` resolves before the connections have
 * closed; a database dropped WITH (FORCE) in that gap kills them, and the
 * 57P01 is an uncaught exception. So this also waits for each client's 'end'.
 */
function watch(pool: pg.Pool): () => Promise<void> {
  const ended: Promise<void>[] = [];
  pool.on("connect", (client) => {
    ended.push(new Promise((resolve) => client.once("end", () => resolve())));
  });
  // An idle connection that dies must still fail the run, but the error as
  // raised carries the client, and Vitest would print its password.
  pool.on("error", (err: Error & { code?: string }) => {
    throw new Error(`idle test database connection died: ${err.code ?? ""} ${err.message}`);
  });
  return async () => {
    await pool.end();
    await Promise.all(ended);
  };
}

/** A clean, fully migrated database for one test file. */
export async function createTestDb(template?: string): Promise<TestDb> {
  const adminUrl = inject("adminUrl");
  const name = `t_${crypto.randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name} TEMPLATE ${template ?? inject("templateDb")}`);
  await admin.end();
  const owner = new pg.Pool({ connectionString: urlFor(adminUrl, name), max: 4 });
  const appUrl = urlFor(adminUrl, name, "tabshora_app", inject("appPassword"));
  const app = new pg.Pool({ connectionString: appUrl, max: 8 });
  const maintenance = new pg.Pool({
    connectionString: urlFor(adminUrl, name, "tabshora_maintenance", inject("maintenancePassword")),
    max: 2,
  });
  const closers = [watch(maintenance), watch(app), watch(owner)];
  const close = async () => {
    for (const end of closers) await end();
  };
  let released = false;
  return {
    name,
    owner,
    app,
    appUrl,
    maintenance,
    release: async () => {
      released = true;
      await close();
    },
    drop: async () => {
      if (!released) await close();
      const c = new pg.Client({ connectionString: adminUrl });
      await c.connect();
      await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await c.end();
    },
  };
}
