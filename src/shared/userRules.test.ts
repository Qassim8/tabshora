import { describe, expect, it } from "vitest";
import {
  LAST_OWNER_MESSAGE,
  SELF_DEMOTE_MESSAGE,
  SELF_DISABLE_MESSAGE,
  disableBlocker,
  emailTaken,
  isAssignableRole,
  roleChangeBlocker,
  scopeProblem,
  type UserFacts,
} from "./userRules";

const owner = (id: string, isActive = true): UserFacts => ({ id, isActive, isOwner: true });
const staff = (id: string, isActive = true): UserFacts => ({ id, isActive, isOwner: false });

describe("disabling a user", () => {
  it("never yourself", () => {
    const users = [owner("a"), owner("b")];
    expect(disableBlocker(users[0] as UserFacts, "a", users)).toBe(SELF_DISABLE_MESSAGE);
    expect(disableBlocker(staff("s"), "s", [staff("s")])).toBe(SELF_DISABLE_MESSAGE);
  });

  it("not the last active owner, but one of two is fine", () => {
    expect(disableBlocker(owner("a"), "x", [owner("a"), staff("x")])).toBe(LAST_OWNER_MESSAGE);
    // The other owner is already disabled: this one is the last.
    expect(disableBlocker(owner("a"), "x", [owner("a"), owner("b", false)])).toBe(LAST_OWNER_MESSAGE);
    expect(disableBlocker(owner("a"), "b", [owner("a"), owner("b")])).toBeNull();
  });

  it("an ordinary user, or an owner already disabled, can be disabled", () => {
    expect(disableBlocker(staff("s"), "a", [owner("a"), staff("s")])).toBeNull();
    expect(disableBlocker(owner("a", false), "x", [owner("a", false), owner("b")])).toBeNull();
  });
});

describe("changing a role", () => {
  it("an owner cannot take the owner role off themselves", () => {
    const users = [owner("a"), owner("b")];
    expect(roleChangeBlocker(owner("a"), "accountant", "a", users)).toBe(SELF_DEMOTE_MESSAGE);
  });

  it("the last owner keeps the role; with another owner it can change", () => {
    expect(roleChangeBlocker(owner("a"), "accountant", "x", [owner("a")])).toBe(LAST_OWNER_MESSAGE);
    expect(roleChangeBlocker(owner("a"), "accountant", "b", [owner("a"), owner("b")])).toBeNull();
  });

  it("staying an owner, or a non-owner changing, is always fine", () => {
    expect(roleChangeBlocker(owner("a"), "owner", "a", [owner("a")])).toBeNull();
    expect(roleChangeBlocker(staff("s"), "owner", "a", [owner("a"), staff("s")])).toBeNull();
    expect(roleChangeBlocker(staff("s"), "accountant", "a", [owner("a"), staff("s")])).toBeNull();
  });
});

describe("role and branches", () => {
  it("only the listed roles are offered", () => {
    expect(isAssignableRole("accountant")).toBe(true);
    expect(isAssignableRole("teacher")).toBe(false);
    expect(isAssignableRole("hr")).toBe(false);
  });

  it("an owner needs no branch; the others need one or «كل الفروع»", () => {
    expect(scopeProblem("owner", { allBranches: false, branchIds: [] })).toBeNull();
    expect(scopeProblem("accountant", { allBranches: false, branchIds: [] })).toMatch(/فرعاً واحداً/);
    expect(scopeProblem("accountant", { allBranches: true, branchIds: [] })).toBeNull();
    expect(scopeProblem("branch_manager", { allBranches: false, branchIds: ["b1"] })).toBeNull();
    expect(scopeProblem("teacher", { allBranches: true, branchIds: [] })).toBe("اختر دوراً من القائمة");
  });
});

describe("email", () => {
  const users = [{ id: "a", email: "Owner@x.com" }];
  it("is unique whatever the case, except for the user's own", () => {
    expect(emailTaken(users, " owner@X.com")).toBe(true);
    expect(emailTaken(users, "owner@x.com", "a")).toBe(false);
    expect(emailTaken(users, "new@x.com")).toBe(false);
  });
});
