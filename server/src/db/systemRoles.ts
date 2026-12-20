import { SYSTEM_ROLES } from "@/shared/roles";
import type { Db } from "./index";

/** The id of the inactive system user created by the base migration. */
export const SYSTEM_USER_ID = "00000000-0000-0000-0000-000000000000";

/**
 * Inserts the system roles and their permissions (src/shared/roles.ts, the
 * same definitions the demo seed uses). Idempotent: existing roles are kept
 * and missing permissions are added, so a new permission ships with a deploy.
 */
export async function seedSystemRoles(db: Db): Promise<void> {
  await db.transaction().execute(async (tx) => {
    for (const def of SYSTEM_ROLES) {
      const role =
        (await tx.selectFrom("roles").select("id").where("key", "=", def.key).executeTakeFirst()) ??
        (await tx
          .insertInto("roles")
          .values({ key: def.key, name: def.name, isSystem: true, createdBy: SYSTEM_USER_ID })
          .returning("id")
          .executeTakeFirstOrThrow());
      const rows = def.grants.flatMap(([resource, actions]) =>
        actions.map((action) => ({ roleId: role.id, resource, action })),
      );
      if (rows.length > 0)
        await tx
          .insertInto("permissions")
          .values(rows)
          .onConflict((oc) => oc.columns(["roleId", "resource", "action"]).doNothing())
          .execute();
    }
  });
}
