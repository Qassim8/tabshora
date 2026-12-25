/**
 * A school with nothing in it yet: the settings, the system roles and the
 * owner who will set everything up. Used to try the first-time setup from
 * zero (development switch) and by tests of the setup checklist.
 */
import type { Id, IsoDateTime } from "@/shared/schemas";
import { defaultEnabledModules } from "@/shared/modules";
import {
  DEFAULT_FINANCE_POLICY,
  DEFAULT_ATTENDANCE_POLICY,
  DEFAULT_MESSAGE_TEMPLATES,
} from "@/shared/schemas";
import { createRng } from "./rng";
import { demoCurrencies, emptyTables, seedRoles, SEED } from "./seed";
import { DEFAULT_EXPENSE_CATEGORIES } from "@/shared/schemas";
import type { MockDb } from "./types";
import { createBranch } from "./ops/setup";

/** The branch every new school starts with (DEC-032). */
export const MAIN_BRANCH = { name: "الرئيسي", code: "MAIN" } as const;

export type EmptySeed = { db: MockDb; ownerId: Id };

const WHEN: IsoDateTime = "2026-12-04T09:00:00+03:00";

export function buildEmptySeed(): EmptySeed {
  const rng = createRng(SEED + 1);
  const newId = () => rng.uuid();
  const ownerId = newId();
  const audit = { createdAt: WHEN, updatedAt: WHEN, createdBy: ownerId };

  const db: MockDb = {
    school: {
      id: newId(),
      name: "مدرستي",
      logoAttachmentId: null,
      phone: null,
      email: null,
      address: null,
      taxNumber: null,
      commercialRegister: null,
      receiptFooter: null,
      // Suggested; the owner picks the school's currency once, in the school page.
      referenceCurrency: "SAR",
      timezone: "Asia/Riyadh",
      defaultCountryCode: "966",
      country: "SA",
      enabledModules: defaultEnabledModules(),
      financePolicy: structuredClone(DEFAULT_FINANCE_POLICY),
      receiptPaperSize: "a4",
      messageTemplates: structuredClone(DEFAULT_MESSAGE_TEMPLATES),
      attendancePolicy: structuredClone(DEFAULT_ATTENDANCE_POLICY),
      ...audit,
    },
    currencies: demoCurrencies(),
    ...emptyTables(),
  };
  const roles = seedRoles(db, newId, audit);
  const ownerRole = roles.get("owner");
  if (!ownerRole) throw new Error("seed: missing owner role");
  db.users.push({
    id: ownerId,
    fullName: "مالك المدرسة",
    email: "owner@school.example",
    phone: null,
    employeeId: null,
    isActive: true,
    lastLoginAt: null,
    ...audit,
  });
  db.userRoles.push({
    id: newId(),
    userId: ownerId,
    roleId: ownerRole.id,
    scopeType: "school",
    scopeId: null,
    ...audit,
  });
  // A new school starts with its one branch, «الرئيسي» (DEC-032): the owner
  // never has to create it, and a school that stays single never sees branches.
  createBranch(
    { db, actorId: ownerId, now: WHEN, today: "2026-12-04", newId },
    {
      name: MAIN_BRANCH.name,
      code: MAIN_BRANCH.code,
      address: null,
      phone: null,
      managerEmployeeId: null,
      genderPolicy: "mixed",
      timezone: null,
      defaultCountryCode: null,
      operatingCurrency: null,
    },
  );
  // A new school starts with the default expense categories (DEC-030).
  for (const name of DEFAULT_EXPENSE_CATEGORIES)
    db.expenseCategories.push({
      id: newId(),
      name,
      archivedAt: null,
      ...audit,
    });
  return { db, ownerId };
}
