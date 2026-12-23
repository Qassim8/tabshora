import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_EXPENSE_CATEGORIES } from "@/shared/schemas";
import { runAdmin } from "../src/cli/admin";
import { getSettings, listCurrencies } from "../src/services/setup/school";
import { startFixture, type Fixture } from "./support/appFixture";

let f: Fixture;
beforeAll(async () => {
  f = await startFixture();
});
afterAll(async () => {
  await f.close();
});

const run = async (argv: string[]) => {
  const out: string[] = [];
  const code = await runAdmin(argv, { db: f.db, clock: () => f.clock.now, jwtSecret: f.jwtSecret }, (l) => out.push(l));
  return { code, out };
};

describe("first install: currencies and `create-school`", () => {
  it("the migration brings the reference currencies", async () => {
    const codes = (await listCurrencies(f.db)).map((c) => c.code);
    expect(codes).toEqual(expect.arrayContaining(["SAR", "USD", "SDG"]));
  });

  it("refuses bad input, an unknown currency, and touches nothing", async () => {
    expect((await run(["create-school"])).code).toBe(2);
    expect((await run(["create-school", "--name", "مدرسة", "--currency", "sar"])).code).toBe(2);
    expect((await run(["create-school", "--name", "مدرسة", "--currency", "ZZZ"])).code).toBe(1);
    expect((await f.t.owner.query("select count(*)::int n from school_settings")).rows[0].n).toBe(0);
  });

  it("creates the school with its main branch, cashbox and currency row, once", async () => {
    const { code, out } = await run(["create-school", "--name", "مدرسة النور", "--currency", "SDG", "--timezone", "Africa/Khartoum", "--country-code", "249"]);
    expect(code).toBe(0);
    expect(out.join("\n")).toContain("مدرسة النور");
    const s = await getSettings(f.db, ["core"]);
    expect(s).toMatchObject({ name: "مدرسة النور", referenceCurrency: "SDG", timezone: "Africa/Khartoum", defaultCountryCode: "249" });
    const q = async (t: string) => (await f.t.owner.query(`select * from ${t}`)).rows;
    expect(await q("branches")).toEqual([expect.objectContaining({ code: "MAIN" })]);
    expect(await q("cashboxes")).toEqual([expect.objectContaining({ currency: "SDG" })]);
    expect(await q("branch_currency_settings")).toEqual([expect.objectContaining({ currency: "SDG" })]);
    expect((await q("expense_categories")).map((c: { name: string }) => c.name)).toEqual([...DEFAULT_EXPENSE_CATEGORIES]);
    expect((await run(["create-school", "--name", "أخرى", "--currency", "SAR"])).code).toBe(1);
    expect((await q("school_settings")).length).toBe(1);
  });
});
