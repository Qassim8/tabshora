import type {
  PickupRestriction,
  StudentSensitive,
  UpdateStudentSensitiveInput,
} from "@/shared/schemas";

/** The form shape of StudentSensitive: text fields as strings. */
export type SensitiveValues = {
  allergies: string;
  chronicConditions: string;
  medications: string;
  pickupRestrictions: PickupRestriction[];
  otherNotes: string;
};

export const EMPTY_SENSITIVE: SensitiveValues = {
  allergies: "",
  chronicConditions: "",
  medications: "",
  pickupRestrictions: [],
  otherNotes: "",
};

export const sensitiveToValues = (
  row: StudentSensitive | null,
): SensitiveValues =>
  row
    ? {
        allergies: row.allergies ?? "",
        chronicConditions: row.chronicConditions ?? "",
        medications: row.medications ?? "",
        pickupRestrictions: row.pickupRestrictions,
        otherNotes: row.otherNotes ?? "",
      }
    : EMPTY_SENSITIVE;

const blank = (s: string) => (s.trim() === "" ? null : s.trim());

export const valuesToSensitive = (
  v: SensitiveValues,
): UpdateStudentSensitiveInput => ({
  allergies: blank(v.allergies),
  chronicConditions: blank(v.chronicConditions),
  medications: blank(v.medications),
  pickupRestrictions: v.pickupRestrictions.filter(
    (r) => r.personName.trim() !== "" || r.reason.trim() !== "",
  ),
  otherNotes: blank(v.otherNotes),
});
