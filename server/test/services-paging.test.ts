import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { paginate, readPage, type PageSpec } from "../src/services/paging";
import { SYSTEM_USER_ID } from "../src/db/systemRoles";
import { startFixture, type Fixture } from "./support/appFixture";

let f: Fixture;
beforeAll(async () => {
  f = await startFixture();
  // 25 people; five share a name so the tie-break matters.
  const rows = Array.from({ length: 25 }, (_, i) => ({
    fullName: i < 5 ? "أحمد الطاهر" : `شخص ${String(i).padStart(2, "0")}`,
    email: `p${i}@school.example`,
    createdBy: SYSTEM_USER_ID,
  }));
  await f.db.insertInto("users").values(rows).execute();
});
afterAll(async () => { await f.close(); });

const spec: PageSpec = {
  sorts: { fullName: "users.full_name", email: "users.email" },
  defaultSort: "email",
  idColumn: "users.id",
};
const base = () =>
  f.db.selectFrom("users").select(["users.id", "users.fullName", "users.email"]).where("users.email", "like", "p%@school.example");

describe("pagination and sorting (02-api §5)", () => {
  it("returns Paginated<T> with the total of the filtered set", async () => {
    const r = await paginate(base(), { page: 2, pageSize: 10 }, spec);
    expect(r).toMatchObject({ total: 25, page: 2, pageSize: 10 });
    expect(r.items).toHaveLength(10);
    const last = await paginate(base(), { page: 3, pageSize: 10 }, spec);
    expect(last.items).toHaveLength(5);
    expect((await paginate(base(), { page: 9, pageSize: 10 }, spec)).items).toEqual([]);
  });

  it("the total follows the filter, not the table", async () => {
    const r = await paginate(base().where("users.fullName", "=", "أحمد الطاهر"), {}, spec);
    expect(r.total).toBe(5);
    expect(r.items).toHaveLength(5);
  });

  it("sorts by the whitelisted column in both directions", async () => {
    const asc = await paginate(base(), { sortBy: "email", sortDir: "asc", pageSize: 50 }, spec);
    const desc = await paginate(base(), { sortBy: "email", sortDir: "desc", pageSize: 50 }, spec);
    const emails = asc.items.map((i) => i.email);
    expect(emails).toEqual([...emails].sort());
    expect(desc.items.map((i) => i.email)).toEqual([...emails].reverse());
  });

  it("uses the default sort when none is asked", async () => {
    const r = await paginate(base(), { pageSize: 50 }, spec);
    expect(r.items.map((i) => i.email)).toEqual([...r.items.map((i) => i.email)].sort());
  });

  it("pages never overlap or skip, even over equal sort values (secondary sort by id)", async () => {
    const seen: string[] = [];
    for (let page = 1; page <= 9; page++) {
      const r = await paginate(base(), { page, pageSize: 3, sortBy: "fullName" }, spec);
      seen.push(...r.items.map((i) => i.id));
    }
    expect(seen).toHaveLength(25);
    expect(new Set(seen).size).toBe(25);
  });

  it("refuses a sortBy that is not on the list, so SQL is never built from the request", async () => {
    for (const bad of ["password_hash", "users.id; drop table users", "fullName desc", "constructor"])
      await expect(paginate(base(), { sortBy: bad }, spec), bad).rejects.toMatchObject({ code: "validation" });
    expect(() => readPage({ sortBy: "x" }, spec)).toThrow();
  });

  it("refuses an oversize page and a page below 1", async () => {
    await expect(paginate(base(), { pageSize: 201 }, spec)).rejects.toThrow();
    await expect(paginate(base(), { page: 0 }, spec)).rejects.toThrow();
  });
});
