/**
 * Rules for placing a student in a section, shared by the UI (to explain why
 * a section is unavailable) and the services (which enforce them).
 */
import type { Gender, GenderPolicy, SectionGender } from "./schemas";

/**
 * Why a student of `gender` cannot join a section, or null when they can.
 * A branch policy "boys"/"girls" admits one gender only; "separated" requires
 * a single-gender section; the section's own gender applies in every case.
 */
export function genderPlacementProblem(
  gender: Gender,
  section: { gender: SectionGender },
  branchPolicy: GenderPolicy,
): string | null {
  if (branchPolicy === "boys" && gender === "female")
    return "هذا الفرع للبنين فقط";
  if (branchPolicy === "girls" && gender === "male")
    return "هذا الفرع للبنات فقط";
  if (section.gender === "boys" && gender === "female")
    return "هذه الشعبة للبنين فقط";
  if (section.gender === "girls" && gender === "male")
    return "هذه الشعبة للبنات فقط";
  if (branchPolicy === "separated" && section.gender === "mixed")
    return "سياسة الفرع فصل البنين عن البنات: الشعبة المختلطة غير مسموحة";
  return null;
}

/** The section genders a branch policy allows when creating a section. */
export function sectionGendersFor(policy: GenderPolicy): SectionGender[] {
  switch (policy) {
    case "boys":
      return ["boys"];
    case "girls":
      return ["girls"];
    case "separated":
      return ["boys", "girls"];
    case "mixed":
      return ["mixed", "boys", "girls"];
  }
}

/** Why a section of `gender` cannot exist in a branch of `policy`, or null. */
export function sectionGenderProblem(
  policy: GenderPolicy,
  gender: SectionGender,
): string | null {
  if (sectionGendersFor(policy).includes(gender)) return null;
  if (policy === "boys") return "هذا الفرع للبنين فقط";
  if (policy === "girls") return "هذا الفرع للبنات فقط";
  return "سياسة الفرع فصل البنين عن البنات: الشعبة المختلطة غير مسموحة";
}

export type CapacityState = {
  capacity: number | null;
  activeCount: number;
  /** null when the section has no capacity set. */
  remaining: number | null;
  isFull: boolean;
};

/** Over capacity is a warning for the user, not a blocking rule. */
export function capacityState(
  capacity: number | null,
  activeCount: number,
): CapacityState {
  const remaining =
    capacity === null ? null : Math.max(0, capacity - activeCount);
  return {
    capacity,
    activeCount,
    remaining,
    isFull: capacity !== null && activeCount >= capacity,
  };
}
