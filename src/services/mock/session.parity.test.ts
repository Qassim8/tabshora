/**
 * The session as the web app sees it, run on the mock (root `npm test`) and
 * on the real server (`npm run server:test`) through the parity harness.
 * Differences between the two are asserted as differences, with the reason.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/shared/errors";
import { grantsFor } from "@/shared/permissions";
import { parityTargets, type Parity } from "@/test/parity";
import type { DemoUsers } from "@/mocks/seed";

const codeOf = async (p: Promise<unknown>) => {
  const e = await p.catch((x: unknown) => x);
  expect(e).toBeInstanceOf(AppError);
  return (e as AppError).code;
};

describe.each(parityTargets)("session (%s)", (kind, make) => {
  let h: Parity;
  beforeEach(async () => {
    h = await make();
  });
  afterEach(() => h.close());

  it("asks for a sign-in before anything else", async () => {
    expect(await codeOf(h.services.session.me())).toBe("unauthenticated");
  });

  it.each<keyof DemoUsers>([
    "owner",
    "branchManager",
    "accountant",
    "studentAffairs",
    "financeAffairs",
    "teacher",
  ])("%s: me() has the seeded user, role and grants of that role", async (who) => {
    await h.as(who);
    const me = await h.services.session.me();
    const id = h.seed.users[who];
    expect(me.user.id).toBe(id);
    expect(me.mustChangePassword).toBe(false);
    const { db } = h.seed;
    const roleIds = db.userRoles.filter((r) => r.userId === id).map((r) => r.roleId);
    expect(me.roles.map((r) => r.key).sort()).toEqual(
      db.roles.filter((r) => roleIds.includes(r.id)).map((r) => r.key).sort(),
    );
    const key = (g: { resource: string; action: string; scopeType: string; scopeId: string | null }) =>
      `${g.resource}:${g.action}:${g.scopeType}:${g.scopeId ?? ""}`;
    expect(me.grants.map(key).sort()).toEqual(
      grantsFor(id, db.userRoles, db.roles, db.permissions).map(key).sort(),
    );
    expect(me.grants.length).toBeGreaterThan(0);
  });

  it("a branch manager's grants are scoped to their branch, an owner's to the school", async () => {
    await h.as("branchManager");
    const mgr = await h.services.session.me();
    expect(mgr.grants.every((g) => g.scopeType === "branch" && g.scopeId !== null)).toBe(true);
    await h.as("owner");
    const owner = await h.services.session.me();
    expect(owner.grants.every((g) => g.scopeType === "school")).toBe(true);
  });

  it("an unknown email is refused", async () => {
    expect(
      await codeOf(h.services.session.login({ email: "nobody@nowhere.example", password: "x".repeat(12) })),
    ).toBe("unauthenticated");
  });

  it("the probe reads what the seed loaded", async () => {
    const users = await h.probe.rows<{ id: string; email: string }>("users", {
      id: h.seed.users.owner,
    });
    expect(users).toHaveLength(1);
    const seeded = h.seed.db.users.find((u) => u.id === h.seed.users.owner);
    expect(users[0]?.email).toBe(seeded?.email);
    expect((await h.probe.rows("branches")).length).toBe(h.seed.db.branches.length);
  });

  // Difference, classified: the mock has no passwords (it is a demo that
  // accepts any); the server does. Not a server defect, not to be copied to
  // the mock.
  it.runIf(kind === "http")("http: a wrong password is refused and nothing is signed in", async () => {
    const owner = h.seed.db.users.find((u) => u.id === h.seed.users.owner);
    const email = owner?.email ?? "";
    expect(await codeOf(h.services.session.login({ email, password: "definitely-not-the-password" }))).toBe(
      "unauthenticated",
    );
    expect(await codeOf(h.services.session.me())).toBe("unauthenticated");
  });

  // Difference, classified: the mock's logout is the UI's job (the acting
  // user lives in the browser); the server ends the session.
  it.runIf(kind === "http")("http: after logout the session no longer answers", async () => {
    await h.as("owner");
    await h.services.session.me();
    await h.services.session.logout();
    expect(await codeOf(h.services.session.me())).toBe("unauthenticated");
  });
});
