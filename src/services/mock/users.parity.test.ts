/**
 * User accounts (DEC-031) on the mock and on the real server: only who holds
 * `users` for the whole school manages them, the last owner and yourself are
 * protected, nobody raises themselves, every change is audited, a temporary
 * password is shown once. What only the server can show (sessions, races, the
 * stored key) is in server/test/users-server.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AuditLog, CreatedUser, Id, User, UserInput } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { SEED_NOW } from "@/mocks/seed";
import {
  EMAIL_TAKEN_MESSAGE,
  LAST_OWNER_MESSAGE,
  OWNER_ONLY_MESSAGE,
  PASSWORD_SHOWN_ONCE_MESSAGE,
  SELF_DEMOTE_MESSAGE,
  SELF_DISABLE_MESSAGE,
  SELF_RESET_MESSAGE,
  SELF_ROLE_MESSAGE,
} from "@/shared/userRules";
import { parityTargets, type Parity } from "@/test/parity";

const TEMPORARY = /^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/;

describe.each(parityTargets)("users (%s)", (kind, make) => {
  let h: Parity;
  beforeEach(async () => {
    h = await make();
    await h.as("owner");
  });
  afterEach(() => h.close());

  const users = () => h.services.users;
  const key = () => crypto.randomUUID();
  const ryd = () => h.seed.scenarios.branches.riyadh;
  const input = (over: Partial<UserInput> = {}): UserInput => ({
    fullName: "ليلى المحاسبة",
    email: "layla@tabshora.example",
    phone: null,
    roleKey: "accountant",
    allBranches: false,
    branchIds: [ryd()],
    ...over,
  });
  const create = (over: Partial<UserInput> = {}) => users().create(input(over), key());
  const rowOf = async (id: Id) => {
    const row = (await users().list()).items.find((i) => i.user.id === id);
    if (!row) throw new Error("not listed");
    return row;
  };
  const audits = (action: string) => h.probe.rows<AuditLog>("auditLogs", { action });
  const rejection = async (p: Promise<unknown>) => {
    const err: unknown = await p.then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(AppError);
    return err as AppError;
  };
  /** Adds a user who has signed in and chosen a password; the calls are theirs from now on. */
  const joins = async (over: Partial<UserInput>) => {
    const c = await create(over);
    await h.signIn(c.user.email, c.temporaryPassword);
    await h.services.session.changePassword({
      currentPassword: c.temporaryPassword,
      newPassword: "a brand new passphrase",
    });
    return c.user;
  };

  describe("who manages users", () => {
    it("only the owner lists and creates", async () => {
      const { items } = await users().list();
      expect(items.map((i) => i.user.id).sort()).toEqual(h.seed.db.users.map((u) => u.id).sort());
      for (const who of ["branchManager", "accountant", "financeAffairs"] as const) {
        await h.as(who);
        expect((await rejection(users().list())).code).toBe("forbidden");
        expect((await rejection(create())).code).toBe("forbidden");
        expect((await rejection(users().setActive(h.seed.users.teacher, false, key()))).code).toBe("forbidden");
        expect((await rejection(users().unlock(h.seed.users.teacher, key()))).code).toBe("forbidden");
        expect((await rejection(users().update(h.seed.users.teacher, input(), key()))).code).toBe("forbidden");
      }
    });

    it("lists each account with its role names, active ones first", async () => {
      const { items } = await users().list();
      const { db } = h.seed;
      for (const i of items) {
        const held = db.userRoles.filter((r) => r.userId === i.user.id).map((r) => r.roleId);
        expect([...i.roleNames].sort()).toEqual(db.roles.filter((r) => held.includes(r.id)).map((r) => r.name).sort());
      }
      const active = items.map((i) => i.user.isActive);
      expect(active).toEqual([...active].sort((a, b) => Number(b) - Number(a)));
    });

    it("a right in one branch is not enough", async () => {
      await h.arrange.grantToRole("branch_manager", "users", ["view", "create"]);
      await h.as("branchManager");
      expect((await rejection(users().list())).code).toBe("forbidden");
      expect((await rejection(create())).code).toBe("forbidden");
    });

    it("offers only the roles the owner may give", async () => {
      expect((await users().list()).roles.map((r) => r.key)).toEqual([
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
      const { user: u, temporaryPassword } = await create();
      expect(u.isActive).toBe(true);
      expect(u.createdBy).toBe(h.seed.users.owner);
      const row = await rowOf(u.id);
      expect(row.roleKey).toBe("accountant");
      expect(row.branchIds).toEqual([ryd()]);
      expect(row.lastLoginAt).toBeNull();
      const [log, ...more] = await audits("user.create");
      expect(more).toEqual([]);
      expect(log?.actorId).toBe(h.seed.users.owner);
      expect(log?.entityId).toBe(u.id);
      // The new user can sign in at once, whatever the case of the email.
      expect((await h.signIn("LAYLA@tabshora.example ", temporaryPassword)).userId).toBe(u.id);
    });

    it("an owner is school-wide whatever the branches say", async () => {
      const { user } = await create({ email: "o2@tabshora.example", roleKey: "owner", branchIds: [] });
      expect((await rowOf(user.id)).allBranches).toBe(true);
    });

    it("the same branch ticked twice counts once", async () => {
      const { user } = await create({ branchIds: [ryd(), ryd()] });
      expect((await rowOf(user.id)).branchIds).toEqual([ryd()]);
    });

    it("refuses a duplicate email, a missing or unknown branch and a bad phone", async () => {
      const taken = await rejection(create({ email: "OWNER@tabshora.example" }));
      expect(taken.code).toBe("conflict");
      expect(taken.message).toBe(EMAIL_TAKEN_MESSAGE);
      expect((await rejection(create({ branchIds: [] }))).code).toBe("validation");
      expect((await rejection(create({ branchIds: [key()] }))).code).toBe("validation");
      expect((await rejection(create({ phone: "123" }))).code).toBe("validation");
      expect(await audits("user.create")).toHaveLength(0);
      expect(await h.probe.rows<User>("users", { fullName: "ليلى المحاسبة" })).toHaveLength(0);
    });
  });

  describe("temporary passwords", () => {
    it("a new user gets a one-time temporary password that is never audited", async () => {
      const { user, temporaryPassword } = await create();
      expect(temporaryPassword).toMatch(TEMPORARY);
      expect(JSON.stringify(await h.probe.rows("auditLogs"))).not.toContain(temporaryPassword);
      expect(await h.signIn(user.email, temporaryPassword)).toEqual({ userId: user.id, mustChangePassword: true });
      expect((await h.services.session.me()).mustChangePassword).toBe(true);
    });

    it("two temporary passwords differ", async () => {
      const a = await create();
      const b = await create({ email: "second@tabshora.example" });
      expect(a.temporaryPassword).not.toBe(b.temporaryPassword);
    });

    it("changing it clears the flag and leaves no value in the log", async () => {
      await joins({});
      expect((await h.services.session.me()).mustChangePassword).toBe(false);
      expect(JSON.stringify(await h.probe.rows("auditLogs"))).not.toContain("a brand new passphrase");
      // Difference, classified: the server records it in `auth_events` (03 §6).
      expect(await audits("user.change_password")).toHaveLength(kind === "mock" ? 1 : 0);
    });

    it("refuses a weak or unchanged new password", async () => {
      const { user, temporaryPassword } = await create();
      await h.signIn(user.email, temporaryPassword);
      const change = (newPassword: string) =>
        h.services.session.changePassword({ currentPassword: temporaryPassword, newPassword });
      expect((await rejection(change("short"))).code).toBe("validation");
      expect((await rejection(change(temporaryPassword))).code).toBe("validation");
      expect((await h.services.session.me()).mustChangePassword).toBe(true);
    });

    it("the owner resets another user's password; never their own, never without the right", async () => {
      const { user } = await create();
      const reset = await users().resetPassword(user.id, key());
      expect(reset.temporaryPassword).toMatch(TEMPORARY);
      expect(await audits("user.reset_password")).toHaveLength(1);
      expect(JSON.stringify(await h.probe.rows("auditLogs"))).not.toContain(reset.temporaryPassword);
      const own = await rejection(users().resetPassword(h.seed.users.owner, key()));
      expect([own.code, own.message]).toEqual(["forbidden", SELF_RESET_MESSAGE]);
      await h.as("accountant");
      expect((await rejection(users().resetPassword(user.id, key()))).code).toBe("forbidden");
    });

    it("the same request again shows no password and changes nothing", async () => {
      const k = key();
      const first: CreatedUser = await users().create(input(), k);
      const again = await rejection(users().create(input(), k));
      expect([again.code, again.message]).toEqual(["conflict", PASSWORD_SHOWN_ONCE_MESSAGE]);
      expect(await audits("user.create")).toHaveLength(1);

      const r = key();
      const { temporaryPassword } = await users().resetPassword(first.user.id, r);
      const repeat = await rejection(users().resetPassword(first.user.id, r));
      expect([repeat.code, repeat.message]).toEqual(["conflict", PASSWORD_SHOWN_ONCE_MESSAGE]);
      expect(await audits("user.reset_password")).toHaveLength(1);
      // The one that was shown still opens the account.
      expect((await h.signIn(first.user.email, temporaryPassword)).userId).toBe(first.user.id);
    });
  });

  describe("changing a user", () => {
    it("changes the role and the branches, keeping the history in the audit log", async () => {
      const { user } = await create();
      await users().update(user.id, input({ roleKey: "branch_manager", allBranches: true, branchIds: [] }), key());
      const row = await rowOf(user.id);
      expect(row.roleKey).toBe("branch_manager");
      expect(row.allBranches).toBe(true);
      expect(await h.probe.rows("userRoles", { userId: user.id })).toHaveLength(1);
      const [log, ...more] = await audits("user.update");
      expect(more).toEqual([]);
      expect(log?.before).toMatchObject({ roleKey: "accountant", branchIds: [ryd()] });
      expect(log?.after).toMatchObject({ roleKey: "branch_manager", allBranches: true });
    });

    it("a role of a module still deferred stays beside the new one", async () => {
      const id = h.seed.users.teacher;
      expect((await rowOf(id)).roleKey).toBeNull();
      const { email } = (await rowOf(id)).user;
      await users().update(id, input({ email }), key());
      const row = await rowOf(id);
      expect(row.roleKey).toBe("accountant");
      expect(row.roleNames).toHaveLength(2);
    });

    it("the new role takes effect on their next request", async () => {
      const user = await joins({});
      const me = async () => (await h.services.session.me()).roles.map((r) => r.key);
      expect(await me()).toEqual(["accountant"]);
      await rejection(users().list());
      await h.as("owner");
      await users().update(user.id, input({ roleKey: "owner", branchIds: [] }), key());
      await h.signIn(user.email, "a brand new passphrase");
      expect(await me()).toEqual(["owner"]);
      expect((await users().list()).items.length).toBeGreaterThan(0);
    });

    it("keeps an email that is their own, refuses someone else's", async () => {
      const { user } = await create();
      await users().update(user.id, input({ fullName: "ليلى أحمد" }), key());
      expect((await rowOf(user.id)).user.fullName).toBe("ليلى أحمد");
      const err = await rejection(users().update(user.id, input({ email: "Owner@tabshora.example" }), key()));
      expect([err.code, err.message]).toEqual(["conflict", EMAIL_TAKEN_MESSAGE]);
    });

    it("an unknown user is not found", async () => {
      for (const change of [
        () => users().update(key(), input(), key()),
        () => users().setActive(key(), false, key()),
        () => users().resetPassword(key(), key()),
        () => users().unlock(key(), key()),
      ])
        expect((await rejection(change())).code).toBe("not_found");
    });

    it("the owner cannot take the owner role off themselves", async () => {
      const err = await rejection(users().update(h.seed.users.owner, input({ email: "owner@tabshora.example" }), key()));
      expect([err.code, err.message]).toEqual(["conflict", SELF_DEMOTE_MESSAGE]);
    });
  });

  describe("nobody raises themselves", () => {
    /** Someone the school lets manage users without being an owner. */
    const manager = async () => {
      await h.arrange.grantToRole("accountant", "users", ["view", "create", "update"]);
      return joins({ allBranches: true, branchIds: [] });
    };
    const wide = (over: Partial<UserInput> = {}) => input({ allBranches: true, branchIds: [], ...over });
    const refused = async (p: Promise<unknown>) => {
      const e = await rejection(p);
      expect(e.code).toBe("forbidden");
      return e.message;
    };

    it("cannot change their own role or branches, but can correct their name", async () => {
      const me = await manager();
      expect(await refused(users().update(me.id, wide({ roleKey: "general_manager" }), key()))).toBe(SELF_ROLE_MESSAGE);
      expect(await refused(users().update(me.id, input(), key()))).toBe(SELF_ROLE_MESSAGE);
      expect(await refused(users().update(me.id, wide({ roleKey: "owner" }), key()))).toBe(OWNER_ONLY_MESSAGE);
      expect((await rowOf(me.id)).roleKey).toBe("accountant");
      await users().update(me.id, wide({ fullName: "ليلى أحمد" }), key());
      expect((await rowOf(me.id)).user.fullName).toBe("ليلى أحمد");
    });

    it("cannot make an owner, nor touch an owner's account", async () => {
      await manager();
      const { owner, accountant } = h.seed.users;
      expect(await refused(create({ email: "x@tabshora.example", roleKey: "owner" }))).toBe(OWNER_ONLY_MESSAGE);
      const seeded = h.seed.db.users.find((u) => u.id === accountant);
      expect(
        await refused(users().update(accountant, wide({ email: seeded?.email ?? "", roleKey: "owner" }), key())),
      ).toBe(OWNER_ONLY_MESSAGE);
      expect(await refused(users().resetPassword(owner, key()))).toBe(OWNER_ONLY_MESSAGE);
      expect(await refused(users().setActive(owner, false, key()))).toBe(OWNER_ONLY_MESSAGE);
      expect(await refused(users().unlock(owner, key()))).toBe(OWNER_ONLY_MESSAGE);
      expect(await refused(users().update(owner, wide({ email: "owner@tabshora.example" }), key()))).toBe(OWNER_ONLY_MESSAGE);
      // The rest is theirs to do.
      await users().setActive(accountant, false, key());
      expect((await rowOf(accountant)).user.isActive).toBe(false);
    });
  });

  describe("disabling", () => {
    it("disables and re-enables, auditing both; a disabled account cannot sign in", async () => {
      const { user, temporaryPassword } = await create();
      expect((await users().setActive(user.id, false, key())).isActive).toBe(false);
      expect(await audits("user.disable")).toHaveLength(1);
      expect((await rejection(h.signIn(user.email, temporaryPassword))).code).toBe("unauthenticated");
      expect((await users().setActive(user.id, true, key())).isActive).toBe(true);
      expect(await audits("user.enable")).toHaveLength(1);
      expect((await h.signIn(user.email, temporaryPassword)).userId).toBe(user.id);
    });

    it("disabling twice writes one row", async () => {
      const { user } = await create();
      await users().setActive(user.id, false, key());
      await users().setActive(user.id, false, key());
      expect(await audits("user.disable")).toHaveLength(1);
    });

    it("never yourself", async () => {
      const err = await rejection(users().setActive(h.seed.users.owner, false, key()));
      expect([err.code, err.message]).toEqual(["conflict", SELF_DISABLE_MESSAGE]);
    });

    it("an owner left alone can neither disable themselves nor give up the role", async () => {
      const second = await joins({ email: "o2@tabshora.example", roleKey: "owner", branchIds: [] });
      await h.as("owner");
      // With two owners the first may disable the second, then re-enable.
      await users().setActive(second.id, false, key());
      await users().setActive(second.id, true, key());
      // The second takes over and disables the first: one owner is left.
      await h.signIn(second.email, "a brand new passphrase");
      await users().setActive(h.seed.users.owner, false, key());
      expect((await rejection(users().setActive(second.id, false, key()))).message).toBe(SELF_DISABLE_MESSAGE);
      expect((await rejection(users().update(second.id, input({ email: second.email }), key()))).message).toBe(
        SELF_DEMOTE_MESSAGE,
      );
      // A disabled owner may lose the role: they do not count as one.
      await users().update(h.seed.users.owner, input({ email: "owner@tabshora.example" }), key());
      expect((await rowOf(h.seed.users.owner)).roleKey).toBe("accountant");
    });

    it("the list says why a button is disabled", async () => {
      const { items } = await users().list();
      expect(items.find((i) => i.isSelf)?.disableBlocker).toBe(SELF_DISABLE_MESSAGE);
      expect(items.find((i) => i.user.id === h.seed.users.accountant)?.disableBlocker).toBeNull();
    });

    it("the last owner is protected from a manager who sees the list", async () => {
      await h.arrange.grantToRole("accountant", "users", ["view"]);
      await joins({ allBranches: true, branchIds: [] });
      expect((await rowOf(h.seed.users.owner)).disableBlocker).toBe(LAST_OWNER_MESSAGE);
    });
  });

  describe("a locked account", () => {
    const soon = new Date(Date.parse(SEED_NOW) + 15 * 60_000).toISOString();
    const past = new Date(Date.parse(SEED_NOW) - 60_000).toISOString();

    it("shows in the list and is unlocked with one audit row", async () => {
      const id = h.seed.users.accountant;
      await h.arrange.lockAccount(id, soon);
      expect((await rowOf(id)).lockedUntil).toBe(soon);
      const k = key();
      await users().unlock(id, k);
      await users().unlock(id, k);
      expect((await rowOf(id)).lockedUntil).toBeNull();
      const logs = await audits("user.unlock");
      expect(logs).toHaveLength(1);
      expect(logs[0]?.before).toEqual({ lockedUntil: soon });
    });

    it("an expired lock is no lock: nothing to show, nothing to write", async () => {
      const id = h.seed.users.accountant;
      await h.arrange.lockAccount(id, past);
      expect((await rowOf(id)).lockedUntil).toBeNull();
      await users().unlock(id, key());
      expect(await audits("user.unlock")).toHaveLength(0);
    });

    it("a new temporary password lifts the lock too", async () => {
      const id = h.seed.users.accountant;
      await h.arrange.lockAccount(id, soon);
      await users().resetPassword(id, key());
      expect((await rowOf(id)).lockedUntil).toBeNull();
    });
  });

  describe("the form's key", () => {
    it("the same change twice is done once; another change with it is refused", async () => {
      const { user } = await create();
      const k = key();
      const first = await users().update(user.id, input({ fullName: "ليلى أحمد" }), k);
      expect(await users().update(user.id, input({ fullName: "ليلى أحمد" }), k)).toEqual(first);
      expect(await audits("user.update")).toHaveLength(1);
      expect((await rejection(users().update(user.id, input({ fullName: "سواها" }), k))).code).toBe("conflict");
      expect((await rejection(users().setActive(user.id, false, k))).code).toBe("conflict");
      expect((await rowOf(user.id)).user.isActive).toBe(true);
    });

    it("a refused change leaves the key usable; a missing key is refused", async () => {
      const k = key();
      await rejection(users().create(input({ branchIds: [] }), k));
      expect((await users().create(input(), k)).user.email).toBe("layla@tabshora.example");
      expect((await rejection(users().create(input({ email: "b@tabshora.example" }), ""))).code).toBe("validation");
    });
  });

  // Only the demo: it takes any password and shows its accounts.
  describe.runIf(kind === "mock")("the demo sign-in", () => {
    it("matches the email to the demo user and reports the last sign-in", async () => {
      const r = await h.signIn("Manager.RYD@tabshora.example", "anything");
      expect(r.userId).toBe(h.seed.users.branchManager);
      const [user] = await h.probe.rows<User>("users", { id: r.userId });
      expect(user?.lastLoginAt).not.toBeNull();
    });

    it("an unknown email says what to do", async () => {
      const err = await rejection(h.signIn("nobody@x.example", "x"));
      expect(err.code).toBe("unauthenticated");
      expect(err.message).toMatch(/حسابات العرض/);
    });

    it("lists the demo users with their email and role keys", async () => {
      const list = await h.services.session.listDemoUsers();
      const owner = list.find((u) => u.id === h.seed.users.owner);
      expect(owner?.email).toBe("owner@tabshora.example");
      expect(owner?.roleKeys).toContain("owner");
    });
  });
});
