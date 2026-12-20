import { grantsFor } from "@/shared/permissions";
import type { Grant, Permission, Role, UserRole } from "@/shared/schemas";
import type { Db } from "../db";

export const GRANTS_TTL_MS = 30_000;

export type Actor = {
  userId: string;
  grants: Grant[];
  roleKeys: string[];
};

/**
 * A user's grants from the database through the shared `grantsFor`, kept 30
 * seconds in memory (03-auth-security §1). Any change to roles or assignments
 * calls `invalidate` so it takes effect at once on this server.
 */
export class GrantsStore {
  private readonly cache = new Map<string, { at: number; actor: Actor }>();
  constructor(
    private readonly db: Db,
    private readonly clock: () => Date,
  ) {}

  invalidate(userId?: string): void {
    if (userId) this.cache.delete(userId);
    else this.cache.clear();
  }

  async actorOf(userId: string): Promise<Actor> {
    const now = this.clock().getTime();
    const hit = this.cache.get(userId);
    if (hit && now - hit.at < GRANTS_TTL_MS) return hit.actor;
    const actor = await loadActor(this.db, userId);
    this.cache.set(userId, { at: now, actor });
    return actor;
  }
}

export async function loadActor(db: Db, userId: string): Promise<Actor> {
  const rows = await db.selectFrom("userRoles").selectAll().where("userId", "=", userId).execute();
  const roleIds = [...new Set(rows.map((r) => r.roleId))];
  const roles = roleIds.length
    ? await db.selectFrom("roles").select(["id", "key"]).where("id", "in", roleIds).execute()
    : [];
  const perms = roleIds.length
    ? await db.selectFrom("permissions").selectAll().where("roleId", "in", roleIds).execute()
    : [];
  // grantsFor only reads ids, scope and (resource, action): the audit columns
  // are not needed, so the narrow rows are completed with placeholders.
  const stamp = { createdAt: "", updatedAt: "", createdBy: "" };
  const grants = grantsFor(
    userId,
    rows.map(
      (r): UserRole => ({
        id: r.id,
        userId: r.userId,
        roleId: r.roleId,
        scopeType: r.scopeType as UserRole["scopeType"],
        scopeId: r.scopeId,
        ...stamp,
      }),
    ),
    roles.map((r): Role => ({ id: r.id, key: r.key, name: "", isSystem: true, ...stamp })),
    perms.map(
      (p): Permission => ({
        id: p.id,
        roleId: p.roleId,
        resource: p.resource as Permission["resource"],
        action: p.action as Permission["action"],
      }),
    ),
  );
  return { userId, grants, roleKeys: roles.map((r) => r.key) };
}
