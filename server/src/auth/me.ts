import { grantsFor } from "@/shared/permissions";
import type { CurrentUser, User } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import type { Db } from "../db";

const iso = (d: Date) => d.toISOString();
const audit = (r: { createdAt: Date; updatedAt: Date; createdBy: string }) => ({
  createdAt: iso(r.createdAt),
  updatedAt: iso(r.updatedAt),
  createdBy: r.createdBy,
});

/** A `users` row as the contract gives it: never the password hash or the lock. */
export const userOf = (u: {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  employeeId: string | null;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string;
}): User => ({
  id: u.id,
  fullName: u.fullName,
  email: u.email,
  phone: u.phone,
  employeeId: u.employeeId,
  isActive: u.isActive,
  lastLoginAt: u.lastLoginAt ? iso(u.lastLoginAt) : null,
  ...audit(u),
});

/** The signed-in user with roles and grants (grants come from the shared `grantsFor`). */
export async function loadCurrentUser(db: Db, userId: string): Promise<CurrentUser> {
  const u = await db.selectFrom("users").selectAll().where("id", "=", userId).executeTakeFirst();
  if (!u) throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
  const userRoles = await db.selectFrom("userRoles").selectAll().where("userId", "=", userId).execute();
  const roleIds = [...new Set(userRoles.map((r) => r.roleId))];
  const roles = roleIds.length
    ? await db.selectFrom("roles").selectAll().where("id", "in", roleIds).execute()
    : [];
  const permissions = roleIds.length
    ? await db.selectFrom("permissions").selectAll().where("roleId", "in", roleIds).execute()
    : [];
  const roleRows = roles.map((r) => ({ id: r.id, key: r.key, name: r.name, isSystem: r.isSystem, ...audit(r) }));
  return {
    user: userOf(u),
    roles: roleRows,
    grants: grantsFor(
      userId,
      userRoles.map((r) => ({
        id: r.id,
        userId: r.userId,
        roleId: r.roleId,
        scopeType: r.scopeType as "school" | "branch" | "section" | "route",
        scopeId: r.scopeId,
        ...audit(r),
      })),
      roleRows,
      permissions.map((p) => ({
        id: p.id,
        roleId: p.roleId,
        resource: p.resource as never,
        action: p.action as never,
      })),
    ),
    mustChangePassword: u.mustChangePassword,
  };
}
