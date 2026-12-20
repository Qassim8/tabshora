/**
 * User accounts and demo sign-in (DEC-031) through the mock services:
 * only the owner manages users, the last owner and yourself are protected,
 * every change is audited, a disabled account cannot sign in.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { Id, UserInput } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { resetDb } from "@/mocks/db";
import { SEED_NOW, type Seed } from "@/mocks/seed";
import type { MockDb } from "@/mocks/types";
import { SELF_DEMOTE_MESSAGE, SELF_DISABLE_MESSAGE } from "@/shared/userRules";
import { createMockServices } from ".";

let seed: Seed;
let db: MockDb;
let actor: Id | null;
const svc = createMockServices({
  getDb: () => db,
  getActorId: () => actor,
  minDelay: 0,
  maxDelay: 0,
  now: () => new Date(SEED_NOW),
});
const as = (who: keyof Seed["users"]) => {
  actor = seed.users[who];
};
const ryd = () => seed.scenarios.branches.riyadh;

const input = (over: Partial<UserInput> = {}): UserInput => ({
  fullName: "ليلى المحاسبة",
  email: "layla@tabshora.example",
  phone: null,
  roleKey: "accountant",
  allBranches: false,
  branchIds: [ryd()],
  ...over,
});

beforeEach(() => {
  seed = resetDb("all");
  db = seed.db;
  as("owner");
});

const rejection = async (p: Promise<unknown>) => {
  const err: unknown = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  return err as AppError;
};

const audits = (action: string) =>
  db.auditLogs.filter((a) => a.action === action);

describe("who manages users", () => {
  it("only the owner lists and creates", async () => {
    expect((await svc.users.list()).items.length).toBe(db.users.length);
    for (const who of ["branchManager", "accountant", "financeAffairs"] as const) {
      as(who);
      expect((await rejection(svc.users.list())).code).toBe("forbidden");
      expect((await rejection(svc.users.create(input()))).code).toBe("forbidden");
    }
  });

  it("offers only the roles the owner may give", async () => {
    const { roles } = await svc.users.list();
    expect(roles.map((r) => r.key)).toEqual([
      "owner",
      "general_manager",
      "branch_manager",
      "accountant",
      "student_affairs",
      "finance_affairs",
    ]);
  });
});

describe("adding a user", () => {
  it("creates the account with its role on the chosen branch, and audits it", async () => {
    const u = (await svc.users.create(input())).user;
    expect(u.isActive).toBe(true);
    const row = (await svc.users.list()).items.find((i) => i.user.id === u.id);
    expect(row?.roleKey).toBe("accountant");
    expect(row?.branchIds).toEqual([ryd()]);
    expect(audits("user.create")).toHaveLength(1);
    // The new user can sign in at once.
    const login = await svc.session.login({ email: "LAYLA@tabshora.example ", password: "x" });
    expect(login.userId).toBe(u.id);
  });

  it("an owner is school-wide whatever the branches say", async () => {
    const u = (
      await svc.users.create(
        input({ email: "o2@tabshora.example", roleKey: "owner", branchIds: [] }),
      )
    ).user;
    const row = (await svc.users.list()).items.find((i) => i.user.id === u.id);
    expect(row?.allBranches).toBe(true);
  });

  it("refuses a duplicate email, a missing branch and a bad phone", async () => {
    expect((await rejection(svc.users.create(input({ email: "OWNER@tabshora.example" })))).code).toBe("conflict");
    expect((await rejection(svc.users.create(input({ branchIds: [] })))).code).toBe("validation");
    expect((await rejection(svc.users.create(input({ phone: "123" })))).code).toBe("validation");
    expect(audits("user.create")).toHaveLength(0);
  });
});

describe("temporary passwords", () => {
  it("a new user gets a one-time temporary password that is never audited", async () => {
    const { user, temporaryPassword } = await svc.users.create(input());
    expect(temporaryPassword).toMatch(/^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);
    expect(JSON.stringify(db.auditLogs)).not.toContain(temporaryPassword);
    const login = await svc.session.login({ email: user.email, password: temporaryPassword });
    expect(login).toEqual({ userId: user.id, mustChangePassword: true });
    actor = user.id;
    expect((await svc.session.me()).mustChangePassword).toBe(true);
  });

  it("two temporary passwords differ", async () => {
    const a = await svc.users.create(input());
    const b = await svc.users.create(input({ email: "second@tabshora.example" }));
    expect(a.temporaryPassword).not.toBe(b.temporaryPassword);
  });

  it("changing it clears the flag and is audited without values", async () => {
    const { user, temporaryPassword } = await svc.users.create(input());
    actor = user.id;
    await svc.session.changePassword({
      currentPassword: temporaryPassword,
      newPassword: "a brand new passphrase",
    });
    expect((await svc.session.me()).mustChangePassword).toBe(false);
    expect(audits("user.change_password")).toHaveLength(1);
    expect(JSON.stringify(db.auditLogs)).not.toContain("a brand new passphrase");
  });

  it("refuses a weak or unchanged new password", async () => {
    const { user, temporaryPassword } = await svc.users.create(input());
    actor = user.id;
    const weak = await rejection(
      svc.session.changePassword({ currentPassword: temporaryPassword, newPassword: "short" }),
    );
    expect(weak.code).toBe("validation");
    const same = await rejection(
      svc.session.changePassword({ currentPassword: "0123456789ab", newPassword: "0123456789ab" }),
    );
    expect(same.code).toBe("validation");
    expect((await svc.session.me()).mustChangePassword).toBe(true);
  });

  it("the owner resets another user's password; never their own, never without the right", async () => {
    const { user } = await svc.users.create(input());
    const reset = await svc.users.resetPassword(user.id);
    expect(reset.temporaryPassword).toMatch(/^[^-]{4}-[^-]{4}-[^-]{4}$/);
    expect(audits("user.reset_password")).toHaveLength(1);
    expect(JSON.stringify(db.auditLogs)).not.toContain(reset.temporaryPassword);
    expect((await rejection(svc.users.resetPassword(seed.users.owner))).code).toBe("forbidden");
    as("accountant");
    expect((await rejection(svc.users.resetPassword(user.id))).code).toBe("forbidden");
  });
});

describe("changing a user", () => {
  it("changes the role and the branches, keeping the history in the audit log", async () => {
    const u = (await svc.users.create(input())).user;
    await svc.users.update(u.id, input({ roleKey: "branch_manager", allBranches: true, branchIds: [] }));
    const row = (await svc.users.list()).items.find((i) => i.user.id === u.id);
    expect(row?.roleKey).toBe("branch_manager");
    expect(row?.allBranches).toBe(true);
    expect(audits("user.update")).toHaveLength(1);
  });

  it("the owner cannot take the owner role off themselves", async () => {
    const err = await rejection(
      svc.users.update(seed.users.owner, input({ email: "owner@tabshora.example" })),
    );
    expect(err.code).toBe("conflict");
  });
});

describe("disabling", () => {
  it("disables and re-enables, auditing both; a disabled account cannot sign in", async () => {
    const u = (await svc.users.create(input())).user;
    await svc.users.setActive(u.id, false);
    expect(audits("user.disable")).toHaveLength(1);
    const err = await rejection(svc.session.login({ email: u.email, password: "x" }));
    expect(err.code).toBe("unauthenticated");
    await svc.users.setActive(u.id, true);
    expect(audits("user.enable")).toHaveLength(1);
    expect((await svc.session.login({ email: u.email, password: "x" })).userId).toBe(u.id);
  });

  it("never yourself", async () => {
    const err = await rejection(svc.users.setActive(seed.users.owner, false));
    expect(err.message).toBe(SELF_DISABLE_MESSAGE);
  });

  it("an owner left alone can neither disable themselves nor give up the role", async () => {
    const second = (
      await svc.users.create(
        input({ email: "o2@tabshora.example", roleKey: "owner", branchIds: [] }),
      )
    ).user;
    // With two owners the first may disable the second, then re-enable.
    await svc.users.setActive(second.id, false);
    await svc.users.setActive(second.id, true);
    // The second takes over and the first steps down: one owner is left.
    actor = second.id;
    await svc.users.setActive(seed.users.owner, false);
    expect((await rejection(svc.users.setActive(second.id, false))).message).toBe(
      SELF_DISABLE_MESSAGE,
    );
    expect(
      (await rejection(svc.users.update(second.id, input({ email: second.email })))).message,
    ).toBe(SELF_DEMOTE_MESSAGE);
  });

  it("the list says why a button is disabled", async () => {
    const items = (await svc.users.list()).items;
    const me = items.find((i) => i.isSelf);
    expect(me?.disableBlocker).toBe(SELF_DISABLE_MESSAGE);
    expect(items.find((i) => i.user.id === seed.users.accountant)?.disableBlocker).toBeNull();
  });
});

describe("the demo sign-in", () => {
  it("matches the email to the demo user and reports the last sign-in", async () => {
    const r = await svc.session.login({ email: "Manager.RYD@tabshora.example", password: "anything" });
    expect(r.userId).toBe(seed.users.branchManager);
    expect(db.users.find((u) => u.id === r.userId)?.lastLoginAt).not.toBeNull();
  });

  it("an unknown email says what to do", async () => {
    actor = null;
    const err = await rejection(svc.session.login({ email: "nobody@x.example", password: "x" }));
    expect(err.code).toBe("unauthenticated");
    expect(err.message).toMatch(/حسابات العرض/);
  });

  it("lists the demo users with their email and role keys", async () => {
    const list = await svc.session.listDemoUsers();
    const owner = list.find((u) => u.id === seed.users.owner);
    expect(owner?.email).toBe("owner@tabshora.example");
    expect(owner?.roleKeys).toContain("owner");
  });
});
