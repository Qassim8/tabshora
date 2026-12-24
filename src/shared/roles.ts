/**
 * The system roles and what each may do (resource × action). Shared by the
 * demo seed (mocks) and the server's role seeding, so the two never drift.
 * Scope (school / branch / section / route) is chosen per user, not here.
 */
import type { PermissionAction, Resource } from "./schemas";

export const ALL_RESOURCES: Resource[] = [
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
  "finance_settings",
  "payments",
  "cashboxes",
  "expenses",
  "expense_categories",
  "canteen",
  "attendance",
  "transport",
  "employees",
  "payroll",
  "reports",
  "oversight",
  "users",
  "audit_log",
];
export const ALL_ACTIONS: PermissionAction[] = [
  "view",
  "create",
  "update",
  "approve",
  "cancel",
  "export",
  "backdate",
  "refund",
  "close",
  "cancel_closed",
];

export type RoleDef = {
  key: string;
  name: string;
  grants: [Resource, PermissionAction[]][];
};

export const SYSTEM_ROLES: RoleDef[] = [
  {
    key: "owner",
    name: "مالك المدرسة",
    grants: ALL_RESOURCES.map((r) => [r, ALL_ACTIONS]),
  },
  {
    key: "general_manager",
    name: "المدير العام",
    grants: [
      ["branches", ["view"]],
      ["academic", ["view", "create", "update"]],
      ["students", ["view", "create", "update", "export"]],
      ["student_sensitive", ["view"]],
      ["student_identity", ["view", "update", "export"]],
      ["external_platform", ["view", "update"]],
      ["guardians", ["view", "create", "update"]],
      ["enrollments", ["view", "create", "update", "approve"]],
      ["fees", ["view", "approve"]],
      ["payments", ["view", "approve", "export"]],
      ["expenses", ["view", "approve"]],
      ["attendance", ["view", "export"]],
      ["transport", ["view"]],
      ["employees", ["view"]],
      ["reports", ["view", "export"]],
      ["audit_log", ["view"]],
    ],
  },
  {
    key: "branch_manager",
    name: "مدير الفرع",
    grants: [
      ["branches", ["view"]],
      ["academic", ["view"]],
      ["students", ["view", "create", "update", "export"]],
      ["student_sensitive", ["view"]],
      ["student_identity", ["view"]],
      ["guardians", ["view", "create", "update"]],
      ["enrollments", ["view", "create", "update"]],
      ["fees", ["view"]],
      ["payments", ["view"]],
      ["cashboxes", ["view"]],
      ["expenses", ["view"]],
      ["attendance", ["view", "create", "update", "export"]],
      ["transport", ["view"]],
      ["employees", ["view"]],
      ["reports", ["view", "export"]],
      ["audit_log", ["view"]],
    ],
  },
  {
    key: "accountant",
    name: "المحاسب",
    grants: [
      ["branches", ["view"]],
      ["academic", ["view"]],
      ["students", ["view"]],
      ["guardians", ["view"]],
      ["fees", ["view", "create", "update", "cancel"]],
      [
        "payments",
        [
          "view",
          "create",
          "approve",
          "cancel",
          "cancel_closed",
          "export",
          "backdate",
          "refund",
        ],
      ],
      ["cashboxes", ["view", "create", "update", "close"]],
      // «cancel» = cancelling after the day closed, or anyone's expense.
      ["expenses", ["view", "create", "update", "cancel"]],
      ["expense_categories", ["view", "create", "update"]],
      ["canteen", ["view", "create", "update", "cancel"]],
      ["reports", ["view", "export"]],
      ["oversight", ["view", "export"]],
    ],
  },
  {
    key: "student_affairs",
    name: "شؤون الطلاب",
    grants: [
      ["branches", ["view"]],
      ["academic", ["view"]],
      ["students", ["view", "create", "update", "export"]],
      ["student_sensitive", ["view", "update"]],
      ["student_identity", ["view", "update", "export"]],
      ["external_platform", ["view"]],
      ["guardians", ["view", "create", "update"]],
      ["enrollments", ["view", "create", "update"]],
      ["attendance", ["view", "create", "update"]],
      ["employees", ["view"]],
    ],
  },
  {
    // One person doing the daily work of a small school (DEC-028):
    // registering students, fees and collection; no settings.
    key: "finance_affairs",
    name: "المسؤول المالي وشؤون الطلاب",
    grants: [
      ["branches", ["view"]],
      ["academic", ["view"]],
      ["students", ["view", "create", "update", "export"]],
      ["student_sensitive", ["view", "update"]],
      ["student_identity", ["view", "update", "export"]],
      ["external_platform", ["view"]],
      ["guardians", ["view", "create", "update"]],
      ["enrollments", ["view", "create", "update"]],
      ["fees", ["view", "create", "update", "cancel"]],
      ["payments", ["view", "create", "approve", "cancel"]],
      // Records and edits own expenses while the day is open; closes the
      // day and reopens the last one (DEC-030). No categories, no
      // cancelling after closing. The financial reports (collected against
      // due, expenses, net cash) but not the oversight ones (DEC-032).
      ["expenses", ["view", "create", "update"]],
      ["cashboxes", ["view", "close"]],
      // Records and corrects the canteen; cancelling is the accountant's (DEC-049).
      ["canteen", ["view", "create", "update"]],
      ["reports", ["view", "export"]],
    ],
  },
  {
    key: "teacher",
    name: "معلم / مسؤول حضور",
    grants: [
      ["branches", ["view"]],
      ["academic", ["view"]],
      ["students", ["view"]],
      ["attendance", ["view", "create", "update"]],
    ],
  },
  {
    key: "transport_supervisor",
    name: "مشرف ترحيل",
    grants: [
      ["branches", ["view"]],
      ["students", ["view"]],
      ["transport", ["view", "update"]],
    ],
  },
  {
    key: "hr",
    name: "الموارد البشرية",
    grants: [
      ["branches", ["view"]],
      ["employees", ["view", "create", "update"]],
      ["payroll", ["view", "create", "update", "approve"]],
    ],
  },
];
