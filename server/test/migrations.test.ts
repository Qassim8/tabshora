import crypto from "node:crypto";
import pg from "pg";
import { describe, expect, it, inject } from "vitest";
import { Resource, PermissionAction } from "@/shared/schemas";
import { SYSTEM_ROLES } from "@/shared/roles";
import { createDb } from "../src/db";
import { seedSystemRoles } from "../src/db/systemRoles";
import { migrateRollback, migrateUp } from "../scripts/migrate";
import { createTestDb } from "./support/testDb";

describe("migrations", () => {
  it("go up, down and up again on a fresh database", async () => {
    const adminUrl = inject("adminUrl");
    const name = `m_${crypto.randomBytes(5).toString("hex")}`;
    const admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${name}`);
    const url = new URL(adminUrl);
    url.pathname = `/${name}`;
    try {
      migrateUp(url.toString());
      migrateRollback(url.toString());
      migrateUp(url.toString());
      const c = new pg.Client({ connectionString: url.toString() });
      await c.connect();
      const { rows } = await c.query("select count(*)::int n from users");
      expect(rows[0].n).toBe(1); // the system actor
      await c.end();
    } finally {
      await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await admin.end();
    }
  });
});

describe("system roles", () => {
  it("every resource and action in the role definitions passes the table's CHECK and the Zod enums", () => {
    for (const r of SYSTEM_ROLES)
      for (const [resource, actions] of r.grants) {
        expect(Resource.safeParse(resource).success).toBe(true);
        for (const a of actions) expect(PermissionAction.safeParse(a).success).toBe(true);
      }
  });

  it("are seeded idempotently", async () => {
    const t = await createTestDb();
    try {
      const db = createDb(t.owner);
      await seedSystemRoles(db);
      const first = await db.selectFrom("permissions").select(db.fn.countAll<number>().as("n")).executeTakeFirstOrThrow();
      await seedSystemRoles(db);
      const second = await db.selectFrom("permissions").select(db.fn.countAll<number>().as("n")).executeTakeFirstOrThrow();
      expect(Number(second.n)).toBe(Number(first.n));
      expect(Number(first.n)).toBeGreaterThan(100);
      const roles = await db.selectFrom("roles").select("key").execute();
      expect(roles.map((r) => r.key).sort()).toEqual(SYSTEM_ROLES.map((r) => r.key).sort());
    } finally {
      await t.drop();
    }
  });

  it("the CHECK constraints of permissions match the Zod enums exactly", async () => {
    const t = await createTestDb();
    try {
      const { rows } = await t.owner.query(
        "select conname, pg_get_constraintdef(oid) def from pg_constraint where conrelid = 'permissions'::regclass and contype = 'c'",
      );
      const defOf = (n: string) => rows.find((r) => r.conname === n)?.def as string;
      const listIn = (def: string) => [...def.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]).sort();
      expect(listIn(defOf("permissions_resource_check"))).toEqual([...Resource.options].sort());
      expect(listIn(defOf("permissions_action_check"))).toEqual([...PermissionAction.options].sort());
    } finally {
      await t.drop();
    }
  });
});
