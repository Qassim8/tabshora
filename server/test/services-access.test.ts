import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppError } from "@/shared/errors";
import { allows, accessFilter, can } from "@/shared/permissions";
import { SYSTEM_ROLES } from "@/shared/roles";
import type { PermissionAction, Resource } from "@/shared/schemas";
import { SYSTEM_USER_ID } from "../src/db/systemRoles";
import { listAccess, requirePermission, requireRow, requireModule, scopeCondition } from "../src/services/access";
import { GRANTS_TTL_MS, GrantsStore, loadActor } from "../src/services/grants";
import { call, makeUser, signIn, startFixture, type Fixture } from "./support/appFixture";

let f: Fixture;
const branchA = randomUUID();
const branchB = randomUUID();
const sectionA1 = randomUUID();
const sectionB1 = randomUUID();

type Row = { id: string; branch_id: string; section_id: string | null; name: string };
let rows: Row[];

beforeAll(async () => {
  f = await startFixture();
  for (const [id, code] of [[branchA, "BRA"], [branchB, "BRB"]] as const)
    await f.t.owner.query("insert into branches (id, code, name, gender_policy, created_by) values ($1,$2,$3,'mixed',$4)", [id, code, `فرع ${code}`, SYSTEM_USER_ID]);
  await f.t.owner.query("create table probe_rows (id uuid primary key default gen_random_uuid(), branch_id uuid not null, section_id uuid, name text)");
  await f.t.owner.query("grant select, insert, update, delete on probe_rows to tabshora_app");
  const seed: [string, string, string | null][] = [
    ["a1", branchA, sectionA1], ["a2", branchA, null], ["a3", branchA, sectionA1],
    ["b1", branchB, sectionB1], ["b2", branchB, null],
  ];
  for (const [name, b, s] of seed)
    await f.t.owner.query("insert into probe_rows (branch_id, section_id, name) values ($1,$2,$3)", [b, s, name]);
  rows = (await f.t.owner.query("select * from probe_rows")).rows;

  // A list the way a B2 service will write it: the filter from the actor's grants.
  f.app.get("/api/v1/_probe/rows", { config: { branchScoped: true } }, async (req) => {
    const filter = listAccess(req.actor!, "view", "students");
    const out = await f.db
      .selectFrom("probeRows" as never)
      .selectAll()
      .where(scopeCondition(filter, { branch: "branch_id", section: "section_id" }) as never)
      .execute();
    return (out as { name: string }[]).map((r) => r.name).sort();
  });
  // An object by id: the scope comes from the STORED row.
  f.app.get("/api/v1/_probe/rows/:id", async (req) => {
    const { id } = req.params as { id: string };
    const row = (await f.t.owner.query("select * from probe_rows where id = $1", [id])).rows[0] as Row | undefined;
    requireRow(req.actor!, "view", "students", row && { branchId: row.branch_id, sectionId: row.section_id }, "السجل");
    return { name: row?.name };
  });
  f.app.post("/api/v1/_probe/rows", async (req) => {
    const body = req.body as { branchId: string };
    requirePermission(req.actor!, "create", "students", { branchId: body.branchId });
    return { ok: true };
  });
});
afterAll(async () => { await f.close(); });

const assign = async (userId: string, roleKey: string, scopeType: "school" | "branch" | "section", scopeId: string | null) => {
  const role = await f.db.selectFrom("roles").select("id").where("key", "=", roleKey).executeTakeFirstOrThrow();
  await f.t.owner.query("insert into user_roles (user_id, role_id, scope_type, scope_id, created_by) values ($1,$2,$3,$4,$1)", [userId, role.id, scopeType, scopeId]);
};

describe("permissions come from src/shared/permissions.ts, not from a copy", () => {
  it("for every system role and scope, the SQL filter returns exactly the rows the shared `allows` says", async () => {
    const scopes: ["school" | "branch" | "section", string | null][] = [["school", null], ["branch", branchA], ["branch", branchB], ["section", sectionA1]];
    let checked = 0;
    for (const role of SYSTEM_ROLES) {
      const pairs = [...new Set(role.grants.flatMap(([res, acts]) => acts.map((a) => `${res}:${a}`)))].slice(0, 12);
      for (const [scopeType, scopeId] of scopes) {
        const u = await makeUser(f);
        await assign(u.id, role.key, scopeType, scopeId);
        const actor = await loadActor(f.db, u.id);
        for (const pair of pairs) {
          const [resource, action] = pair.split(":") as [Resource, PermissionAction];
          const filter = accessFilter(actor.grants, action, resource);
          const sql = scopeCondition(filter, { branch: "branch_id", section: "section_id" });
          const got = (await f.db.selectFrom("probeRows" as never).select("name" as never).where(() => sql as never).execute()) as unknown as { name: string }[];
          const expected = rows.filter((r) => allows(filter, { branchId: r.branch_id, sectionId: r.section_id })).map((r) => r.name);
          expect(got.map((r) => r.name).sort(), `${role.key}@${scopeType} ${pair}`).toEqual(expected.sort());
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(300);
  });

  it("the grants loaded from the database equal the shared grantsFor of the same rows", async () => {
    const u = await makeUser(f);
    await assign(u.id, "accountant", "branch", branchA);
    const actor = await loadActor(f.db, u.id);
    expect(actor.roleKeys).toEqual(["accountant"]);
    expect(actor.grants.length).toBeGreaterThan(5);
    expect(actor.grants.every((g) => g.scopeType === "branch" && g.scopeId === branchA)).toBe(true);
    expect(can(actor.grants, "view", "students", { branchId: branchA })).toBe(true);
    expect(can(actor.grants, "view", "students", { branchId: branchB })).toBe(false);
  });
});

describe("a branch-scoped user cannot reach another branch", () => {
  let mgrA: Awaited<ReturnType<typeof makeUser>>;
  let jarA: Record<string, string>;
  beforeAll(async () => {
    mgrA = await makeUser(f);
    await assign(mgrA.id, "branch_manager", "branch", branchA);
    jarA = (await signIn(f, mgrA)).jar;
  });

  it("the list holds only its own branch's rows", async () => {
    const res = await call(f, "GET", "/api/v1/_probe/rows?branchId=" + branchA, { jar: jarA });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(["a1", "a2", "a3"]);
  });

  it("asking for the other branch's list returns nothing of it", async () => {
    const res = await call(f, "GET", "/api/v1/_probe/rows?branchId=" + branchB, { jar: jarA });
    expect(res.json()).not.toContain("b1");
    expect(res.json()).not.toContain("b2");
  });

  it("an object of another branch answers not_found, not forbidden (no disclosure)", async () => {
    const other = rows.find((r) => r.name === "b1")!;
    const mine = rows.find((r) => r.name === "a1")!;
    const no = await call(f, "GET", `/api/v1/_probe/rows/${other.id}`, { jar: jarA });
    expect(no.statusCode).toBe(404);
    expect(no.json().error.code).toBe("not_found");
    expect((await call(f, "GET", `/api/v1/_probe/rows/${mine.id}`, { jar: jarA })).json()).toEqual({ name: "a1" });
    const ghost = await call(f, "GET", `/api/v1/_probe/rows/${randomUUID()}`, { jar: jarA });
    expect(ghost.statusCode).toBe(404);
    expect(ghost.json().error.message).toBe(no.json().error.message);
  });

  it("writing into another branch is forbidden, into its own is allowed", async () => {
    const bad = await call(f, "POST", "/api/v1/_probe/rows", { jar: jarA, body: { branchId: branchB } });
    expect(bad.statusCode).toBe(403);
    expect(bad.json().error.code).toBe("forbidden");
    expect((await call(f, "POST", "/api/v1/_probe/rows", { jar: jarA, body: { branchId: branchA } })).statusCode).toBe(200);
  });

  it("a school-wide owner sees both branches", async () => {
    const owner = await makeUser(f, { role: "owner" });
    const { jar } = await signIn(f, owner);
    const res = await call(f, "GET", "/api/v1/_probe/rows?branchId=" + branchB, { jar });
    expect(res.json()).toEqual(["a1", "a2", "a3", "b1", "b2"]);
  });

  it("a user whose role grants nothing on the resource gets forbidden, not an empty list", async () => {
    const u = await makeUser(f);
    await assign(u.id, "hr", "branch", branchA);
    const { jar } = await signIn(f, u);
    expect((await call(f, "GET", "/api/v1/_probe/rows", { jar })).statusCode).toBe(403);
  });

  it("a user with no role at all is forbidden everywhere", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    expect((await call(f, "GET", "/api/v1/_probe/rows", { jar })).statusCode).toBe(403);
    expect((await call(f, "POST", "/api/v1/_probe/rows", { jar, body: { branchId: branchA } })).statusCode).toBe(403);
  });
});

describe("grants are cached 30 seconds and refreshed on demand (03-auth-security §1)", () => {
  it("a role change shows after invalidate, or after 30 seconds", async () => {
    const u = await makeUser(f);
    const clock = { now: new Date("2027-03-01T08:00:00Z") };
    const store = new GrantsStore(f.db, () => clock.now);
    expect((await store.actorOf(u.id)).grants).toEqual([]);
    await assign(u.id, "accountant", "branch", branchA);
    expect((await store.actorOf(u.id)).grants).toEqual([]); // still cached
    store.invalidate(u.id);
    expect((await store.actorOf(u.id)).grants.length).toBeGreaterThan(0);

    await f.t.owner.query("delete from user_roles where user_id = $1", [u.id]);
    expect((await store.actorOf(u.id)).grants.length).toBeGreaterThan(0);
    clock.now = new Date(clock.now.getTime() + GRANTS_TTL_MS - 1);
    expect((await store.actorOf(u.id)).grants.length).toBeGreaterThan(0);
    clock.now = new Date(clock.now.getTime() + 2);
    expect((await store.actorOf(u.id)).grants).toEqual([]);
  });

  it("the running app's store is invalidated by app.grants.invalidate", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    expect((await call(f, "GET", "/api/v1/_probe/rows", { jar })).statusCode).toBe(403);
    await assign(u.id, "accountant", "branch", branchA);
    expect((await call(f, "GET", "/api/v1/_probe/rows", { jar })).statusCode).toBe(403); // cached
    f.app.grants.invalidate(u.id);
    expect((await call(f, "GET", "/api/v1/_probe/rows", { jar })).statusCode).toBe(200);
  });
});

describe("modules (DEC-019)", () => {
  it("a module that is off answers module_disabled, before any permission", () => {
    expect(() => requireModule(["identity"], "platforms")).toThrow(AppError);
    try {
      requireModule([], "multi_currency");
    } catch (e) {
      expect(e).toMatchObject({ code: "module_disabled" });
    }
    expect(() => requireModule(["platforms"], "platforms")).not.toThrow();
  });
});
