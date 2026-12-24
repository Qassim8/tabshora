import { z } from "zod";
import { auditFields, Id, IsoDateTime } from "./common";

export const Resource = z.enum([
  "school_settings",
  "branches",
  "academic",
  "students",
  "student_sensitive",
  "student_identity",
  "external_platform",
  "guardians",
  "enrollments",
  "fees",
  /** Fee items, price list, discount presets and finance policies (owner). */
  "finance_settings",
  "payments",
  "cashboxes",
  "expenses",
  /** Expense categories: add, archive (owner, accountant). */
  "expense_categories",
  /** The canteen's daily revenue and purchases (DEC-049). */
  "canteen",
  "attendance",
  "transport",
  "employees",
  "payroll",
  "reports",
  /** Discounts, cancellations and corrections report (owner, accountant). */
  "oversight",
  "users",
  "audit_log",
]);
export type Resource = z.infer<typeof Resource>;

export const PermissionAction = z.enum([
  "view",
  "create",
  "update",
  "approve",
  "cancel",
  "export",
  /** payments: a receipt dated before today (owner, accountant). */
  "backdate",
  /** payments: give money back from a receipt (refundPolicy = manual). */
  "refund",
  /** cashboxes: close a cash day and reopen the last closed one (DEC-030). */
  "close",
  /**
   * payments: cancel a receipt whose cash day is already closed (owner and
   * accountant only). `cancel` alone covers the receipts of an open day.
   */
  "cancel_closed",
]);
export type PermissionAction = z.infer<typeof PermissionAction>;

export const ScopeType = z.enum(["school", "branch", "section", "route"]);
export type ScopeType = z.infer<typeof ScopeType>;

export const User = z.object({
  id: Id,
  fullName: z.string().min(2),
  email: z.email(),
  phone: z.string().nullable(),
  employeeId: Id.nullable(),
  isActive: z.boolean(),
  lastLoginAt: IsoDateTime.nullable(),
  ...auditFields,
});
export type User = z.infer<typeof User>;

export const Role = z.object({
  id: Id,
  key: z.string().regex(/^[a-z_]+$/),
  name: z.string().min(1),
  isSystem: z.boolean(),
  ...auditFields,
});
export type Role = z.infer<typeof Role>;

/** What a role may do. Where it applies comes from UserRole. */
export const Permission = z.object({
  id: Id,
  roleId: Id,
  resource: Resource,
  action: PermissionAction,
});
export type Permission = z.infer<typeof Permission>;

/** One row per (user, role, scope). scopeId is null for school scope. */
export const UserRole = z
  .object({
    id: Id,
    userId: Id,
    roleId: Id,
    scopeType: ScopeType,
    scopeId: Id.nullable(),
    ...auditFields,
  })
  .refine((r) => (r.scopeType === "school") === (r.scopeId === null), {
    message: "scopeId مطلوب لكل نطاق عدا المدرسة",
  });
export type UserRole = z.infer<typeof UserRole>;

export const AuditLog = z.object({
  id: Id,
  actorId: Id,
  action: z.string().min(1),
  entityType: z.string().min(1),
  entityId: Id,
  branchId: Id.nullable(),
  before: z.record(z.string(), z.unknown()).nullable(),
  after: z.record(z.string(), z.unknown()).nullable(),
  reason: z.string().nullable(),
  at: IsoDateTime,
});
export type AuditLog = z.infer<typeof AuditLog>;

/** Flattened permission the client and services evaluate. */
export const Grant = z.object({
  resource: Resource,
  action: PermissionAction,
  scopeType: ScopeType,
  scopeId: Id.nullable(),
});
export type Grant = z.infer<typeof Grant>;
