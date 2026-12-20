/**
 * Single-branch mode (DEC-032, docs/server/02-api.md §3): while the school
 * has exactly one active branch, a missing `branchId` in the query or body is
 * filled with it before validation. It grants nothing: the permission check
 * in the service runs on the filled value like any other.
 */
import type { FastifyInstance } from "fastify";
import type { Db } from "../db";

export class SingleBranch {
  private cached: { id: string | null } | null = null;
  constructor(private readonly db: Db) {}

  /** Call after any change to `branches` (create, archive, restore). */
  invalidate(): void {
    this.cached = null;
  }

  async only(): Promise<string | null> {
    if (this.cached) return this.cached.id;
    const rows = await this.db
      .selectFrom("branches")
      .select("id")
      .where("archivedAt", "is", null)
      .where("status", "=", "active")
      .limit(2)
      .execute();
    this.cached = { id: rows.length === 1 ? (rows[0]?.id ?? null) : null };
    return this.cached.id;
  }
}

/** Routes that say `branchScoped: true` get the fill. */
export function registerSingleBranch(app: FastifyInstance, single: SingleBranch): void {
  app.addHook("preValidation", async (req) => {
    if (!req.routeOptions.config?.branchScoped) return;
    const id = await single.only();
    if (!id) return;
    const fill = (target: unknown): void => {
      if (target && typeof target === "object") {
        const t = target as Record<string, unknown>;
        if (t.branchId === undefined) t.branchId = id;
      }
    };
    fill(req.query);
    if (req.method !== "GET" && req.method !== "HEAD") fill(req.body);
  });
}
