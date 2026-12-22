/**
 * Loads the demo school (`buildDemoSeed`, «النيلين الأهلية») into an empty,
 * migrated database, to try the server with the real screens. Only the tables
 * the server has are loaded: expenses arrive with B3-2. For development only.
 *
 *   SEED_DATABASE_URL  the database owner's connection (not tabshora_app)
 *   FILES_DIR          the server's files directory
 *   RECEIPT_TOKEN_KEYS the server's own value, so the demo receipts' codes work
 *   SEED_PASSWORD      the password of every demo user; made up and printed
 *                      once when not set
 *
 * Run `npm run migrate` first, then `npm run load-seed`.
 */
import crypto from "node:crypto";
import pg from "pg";
import { buildDemoSeed } from "@/mocks/seedDemo";
import { hashPassword } from "../src/auth/passwordHash";
import { parseReceiptKeys } from "../src/env";
import { SYSTEM_USER_ID } from "../src/db/systemRoles";
import { seedToSql } from "../test/support/seedToSql";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("load-seed is for development databases only");
  const url = required("SEED_DATABASE_URL");
  const filesDir = required("FILES_DIR");
  const receiptKeys = parseReceiptKeys(required("RECEIPT_TOKEN_KEYS"));
  const given = process.env.SEED_PASSWORD;
  const password = given || crypto.randomBytes(12).toString("base64url");

  const owner = new pg.Pool({ connectionString: url, max: 2 });
  try {
    const used = await owner.query<{ n: string }>(
      `select (select count(*) from students) + (select count(*) from school_settings)
            + (select count(*) from users where id <> $1) as n`,
      [SYSTEM_USER_ID],
    );
    if (Number(used.rows[0]?.n) !== 0)
      throw new Error("the database is not empty: load-seed writes only into a freshly migrated one");

    const seed = buildDemoSeed();
    await seedToSql(owner, seed.db, { passwordHash: await hashPassword(password), filesDir, receiptKeys });

    const email = seed.db.users.find((u) => u.id === seed.users.owner)?.email;
    console.log(`loaded: ${seed.db.students.length} students, ${seed.db.familyAccounts.length} families, ${seed.db.payments.length} receipts`);
    console.log(`sign in as ${email}${given ? " with SEED_PASSWORD" : ` / ${password}`}`);
  } finally {
    await owner.end();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
