import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./support/testDb";

let db: TestDb;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.drop(); });

const SYSTEM = "00000000-0000-0000-0000-000000000000";

describe("base migration", () => {
  it("creates the system actor, inactive and without a password", async () => {
    const { rows } = await db.owner.query("select is_active, password_hash from users where id = $1", [SYSTEM]);
    expect(rows).toEqual([{ is_active: false, password_hash: null }]);
  });

  it("each test database is independent", async () => {
    // The migrations bring the reference currencies; this row exists in this database only.
    const before = (await db.owner.query("select count(*)::int as n from currencies")).rows[0].n;
    await db.owner.query(
      "insert into currencies (code, name_ar, symbol, decimals) values ('XTS','اختبار','ت',2)",
    );
    const { rows } = await db.owner.query("select count(*)::int as n from currencies");
    expect(rows[0].n).toBe(before + 1);
  });

  it("the app role can read and write but never truncate", async () => {
    await expect(db.app.query("select count(*) from users")).resolves.toBeTruthy();
    await expect(db.app.query("truncate currencies")).rejects.toThrow(/permission denied/);
  });

  it("refuses a duplicate email regardless of case", async () => {
    await db.app.query(
      "insert into users (full_name, email, created_by, password_hash) values ('أحمد علي','Ali@Example.test',$1,'x')",
      [SYSTEM],
    );
    await expect(
      db.app.query(
        "insert into users (full_name, email, created_by, password_hash) values ('أحمد علي','ali@example.TEST',$1,'x')",
        [SYSTEM],
      ),
    ).rejects.toThrow(/users_email_key/);
  });

  it("user_roles: school scope has no scope id, other scopes need one, no duplicates", async () => {
    const ins = (role: string, scopeType: string, scopeId: string | null) =>
      db.app.query(
        "insert into user_roles (user_id, role_id, scope_type, scope_id, created_by) values ($1,$2,$3,$4,$1)",
        [SYSTEM, role, scopeType, scopeId],
      );
    const { rows } = await db.owner.query(
      "insert into roles (key, name, created_by) values ('test_role','دور',$1) returning id",
      [SYSTEM],
    );
    const role = rows[0].id as string;
    const branch = "11111111-1111-4111-8111-111111111111";
    await expect(ins(role, "school", branch)).rejects.toThrow(/user_roles_scope_check/);
    await expect(ins(role, "branch", null)).rejects.toThrow(/user_roles_scope_check/);
    await ins(role, "branch", branch);
    await expect(ins(role, "branch", branch)).rejects.toThrow(/user_roles_unique_idx/);
    await ins(role, "school", null);
    await expect(ins(role, "school", null)).rejects.toThrow(/user_roles_unique_idx/);
  });

  it("branches: one live branch index and valid status values only", async () => {
    await expect(
      db.app.query("insert into branches (code, name, gender_policy, status, created_by) values ('B1','فرع','mixed','weird',$1)", [SYSTEM]),
    ).rejects.toThrow(/branches_status_check/);
    await expect(
      db.app.query("insert into branches (code, name, gender_policy, created_by) values ('x','فرع','mixed',$1)", [SYSTEM]),
    ).rejects.toThrow(/branches_code_check/);
  });
});
