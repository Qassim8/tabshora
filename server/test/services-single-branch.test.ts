import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { SYSTEM_USER_ID } from "../src/db/systemRoles";
import { requirePermission } from "../src/services/access";
import { call, makeUser, signIn, startFixture, type Fixture } from "./support/appFixture";

let f: Fixture;
const idA = randomUUID();
const idB = randomUUID();
let owner: Awaited<ReturnType<typeof makeUser>>;
let jar: Record<string, string>;

const addBranch = (id: string, code: string) =>
  f.t.owner.query("insert into branches (id, code, name, gender_policy, created_by) values ($1,$2,$3,'mixed',$4)", [id, code, `فرع ${code}`, SYSTEM_USER_ID]);

beforeAll(async () => {
  f = await startFixture();
  const api = f.app.withTypeProvider<ZodTypeProvider>();
  // As a B2 route will be written: branchId required by the schema, filled when the school has one branch.
  api.get("/api/v1/_sb/list", { config: { branchScoped: true }, schema: { querystring: z.object({ branchId: z.uuid() }) } },
    async (req) => ({ branchId: req.query.branchId }));
  api.post("/api/v1/_sb/create", { config: { branchScoped: true }, schema: { body: z.object({ branchId: z.uuid(), name: z.string() }) } },
    async (req) => {
      requirePermission(req.actor!, "create", "students", { branchId: req.body.branchId });
      return { branchId: req.body.branchId };
    });
  api.get("/api/v1/_sb/plain", { schema: { querystring: z.object({ branchId: z.uuid() }) } },
    async (req) => ({ branchId: req.query.branchId }));
  owner = await makeUser(f, { role: "owner" });
  jar = (await signIn(f, owner)).jar;
});
afterAll(async () => { await f.close(); });

describe("single-branch mode fills a missing branchId (DEC-032, 02-api §3)", () => {
  it("with no branch yet, nothing is filled and the schema asks for it", async () => {
    f.app.singleBranch.invalidate();
    const res = await call(f, "GET", "/api/v1/_sb/list", { jar });
    expect(res.statusCode).toBe(422);
  });

  it("with exactly one active branch, the query and the body get it", async () => {
    await addBranch(idA, "AAA");
    f.app.singleBranch.invalidate();
    const q = await call(f, "GET", "/api/v1/_sb/list", { jar });
    expect(q.statusCode).toBe(200);
    expect(q.json()).toEqual({ branchId: idA });
    const b = await call(f, "POST", "/api/v1/_sb/create", { jar, body: { name: "x" } });
    expect(b.statusCode).toBe(200);
    expect(b.json()).toEqual({ branchId: idA });
  });

  it("an explicit branchId is never overwritten", async () => {
    const other = randomUUID();
    const res = await call(f, "GET", "/api/v1/_sb/list?branchId=" + other, { jar });
    expect(res.json()).toEqual({ branchId: other });
  });

  it("only routes that ask for it are touched", async () => {
    expect((await call(f, "GET", "/api/v1/_sb/plain", { jar })).statusCode).toBe(422);
  });

  it("the fill grants nothing: the permission check runs on the filled branch", async () => {
    const u = await makeUser(f);
    const role = await f.db.selectFrom("roles").select("id").where("key", "=", "accountant").executeTakeFirstOrThrow();
    // An accountant of a branch that is NOT the only one.
    await f.t.owner.query("insert into user_roles (user_id, role_id, scope_type, scope_id, created_by) values ($1,$2,'branch',$3,$1)", [u.id, role.id, randomUUID()]);
    const { jar: j } = await signIn(f, u);
    const res = await call(f, "POST", "/api/v1/_sb/create", { jar: j, body: { name: "x" } });
    expect(res.statusCode).toBe(403);
  });

  it("with two active branches the field is required again", async () => {
    await addBranch(idB, "BBB");
    f.app.singleBranch.invalidate();
    expect((await call(f, "GET", "/api/v1/_sb/list", { jar })).statusCode).toBe(422);
  });

  it("an archived or suspended branch does not count as a branch", async () => {
    await f.t.owner.query("update branches set archived_at = now() where id = $1", [idB]);
    f.app.singleBranch.invalidate();
    expect((await call(f, "GET", "/api/v1/_sb/list", { jar })).json()).toEqual({ branchId: idA });
    await f.t.owner.query("update branches set archived_at = null, status = 'suspended' where id = $1", [idB]);
    f.app.singleBranch.invalidate();
    expect((await call(f, "GET", "/api/v1/_sb/list", { jar })).json()).toEqual({ branchId: idA });
  });

  it("is remembered until invalidated (it is a cache)", async () => {
    await f.t.owner.query("update branches set status = 'active' where id = $1", [idB]);
    expect((await call(f, "GET", "/api/v1/_sb/list", { jar })).statusCode).toBe(200); // stale on purpose
    f.app.singleBranch.invalidate();
    expect((await call(f, "GET", "/api/v1/_sb/list", { jar })).statusCode).toBe(422);
  });
});
