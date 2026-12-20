import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { requireModule } from "../src/services/access";
import { call, makeUser, signIn, startFixture, type Fixture } from "./support/appFixture";

const probe = (f: Fixture) => {
  f.app
    .withTypeProvider<ZodTypeProvider>()
    .get("/api/v1/_mod/platforms", async () => {
      requireModule(f.app.modules, "platforms");
      return { ok: true };
    });
};

describe("ENABLED_MODULES reaches requireModule (DEC-040)", () => {
  let off: Fixture;
  let on: Fixture;
  beforeAll(async () => {
    off = await startFixture({ modules: "core,fees,cash" });
    on = await startFixture({ modules: "core,fees,cash,identity,platforms" });
    probe(off);
    probe(on);
  });
  afterAll(async () => {
    await off.close();
    await on.close();
  });

  it("a module that is not in the list answers module_disabled", async () => {
    const u = await makeUser(off, { role: "owner" });
    const { jar } = await signIn(off, u);
    const res = await call(off, "GET", "/api/v1/_mod/platforms", { jar });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("module_disabled");
  });

  it("a listed module passes", async () => {
    const u = await makeUser(on, { role: "owner" });
    const { jar } = await signIn(on, u);
    expect((await call(on, "GET", "/api/v1/_mod/platforms", { jar })).statusCode).toBe(200);
    expect(on.app.modules).toEqual(["core", "fees", "cash", "identity", "platforms"]);
  });
});
