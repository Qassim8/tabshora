import { describe, expect, it } from "vitest";
import * as S from "@/shared/schemas";
import { can, grantsFor } from "@/shared/permissions";
import { buildEmptySeed } from "./seedEmpty";
import { setupFacts } from "./ops/setup";

describe("the empty school", () => {
  const { db, ownerId } = buildEmptySeed();

  it("has settings, roles and one owner, and nothing else", () => {
    expect(S.SchoolSettings.safeParse(db.school).success).toBe(true);
    expect(db.users).toHaveLength(1);
    expect(db.users[0]?.id).toBe(ownerId);
    for (const t of [
      "branches",
      "academicYears",
      "stages",
      "grades",
      "sections",
      "students",
      "guardians",
      "enrollments",
      "payments",
      "charges",
      "familyAccounts",
      "priceListEntries",
    ] as const)
      expect(db[t], t).toHaveLength(0);
  });

  it("gives the owner the grants the setup needs", () => {
    const grants = grantsFor(ownerId, db.userRoles, db.roles, db.permissions);
    expect(can(grants, "update", "school_settings")).toBe(true);
    expect(can(grants, "create", "branches")).toBe(true);
    expect(can(grants, "create", "academic")).toBe(true);
  });

  it("reports every setup step as undone", () => {
    expect(setupFacts(db)).toEqual({
      schoolProfileDone: false,
      activeBranches: 0,
      currentYearId: null,
      grades: 0,
      sections: 0,
      students: 0,
      pricesThisYear: 0,
    });
  });
});
