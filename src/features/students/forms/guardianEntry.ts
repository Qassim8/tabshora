import { z } from "zod";
import {
  GuardianRelation,
  MAX_GUARDIANS_PER_STUDENT,
  PreferredContact,
  type Guardian,
  type GuardianLookup,
  type RegisterGuardianInput,
} from "@/shared/schemas";
import { normalizePhone } from "@/shared/phone";

/**
 * One guardian in a form: an existing record picked from the search, or a new
 * one typed in. Flat on purpose, so React Hook Form can edit it in place.
 */
export const GuardianEntry = z
  .object({
    /** Client-side id for list keys. */
    key: z.string(),
    mode: z.enum(["existing", "new"]),
    /** Existing guardians only. */
    guardianId: z.string().nullable(),
    fullName: z.string().trim().min(2, "اكتب اسم ولي الأمر"),
    phone: z.string().trim(),
    altPhone: z.string().trim(),
    preferredContact: PreferredContact,
    relation: GuardianRelation,
    isPayer: z.boolean(),
    /** New guardians: the user saw an existing one with this phone and went on. */
    confirmDuplicatePhone: z.boolean(),
    /** For display of existing guardians. */
    childrenCount: z.int().nonnegative(),
  })
  .superRefine((g, ctx) => {
    if (g.mode === "existing") {
      if (!g.guardianId)
        ctx.addIssue({
          code: "custom",
          path: ["guardianId"],
          message: "اختر ولي الأمر",
        });
      return;
    }
    if (normalizePhone(g.phone) === null)
      ctx.addIssue({
        code: "custom",
        path: ["phone"],
        message: "أدخل رقم هاتف صالحاً (مثل 0501234567)",
      });
    if (g.altPhone !== "" && normalizePhone(g.altPhone) === null)
      ctx.addIssue({
        code: "custom",
        path: ["altPhone"],
        message: "الرقم البديل غير صالح",
      });
  });
export type GuardianEntry = z.infer<typeof GuardianEntry>;

export const MAX_GUARDIANS = MAX_GUARDIANS_PER_STUDENT;

export const newKey = (): string => crypto.randomUUID();

/** An existing guardian picked from the search. */
export function entryFromGuardian(
  g: Guardian,
  relation: GuardianEntry["relation"],
  isPayer: boolean,
  childrenCount = 0,
): GuardianEntry {
  return {
    key: newKey(),
    mode: "existing",
    guardianId: g.id,
    fullName: g.fullName,
    phone: g.phone,
    altPhone: g.altPhone ?? "",
    preferredContact: g.preferredContact,
    relation,
    isPayer,
    confirmDuplicatePhone: false,
    childrenCount,
  };
}

/** What the services receive for one entry. */
export function toRegisterGuardian(e: GuardianEntry): RegisterGuardianInput {
  return {
    guardian:
      e.mode === "existing"
        ? { mode: "existing", guardianId: e.guardianId ?? "" }
        : {
            mode: "new",
            confirmDuplicatePhone: e.confirmDuplicatePhone,
            data: {
              fullName: e.fullName,
              phone: e.phone,
              altPhone: e.altPhone === "" ? null : e.altPhone,
              email: null,
              address: null,
              preferredContact: e.preferredContact,
            },
          },
    relation: e.relation,
    isPayer: e.isPayer,
    isPrimaryContact: false,
  };
}

/** A guardian typed in (not found by the search). */
export const blankGuardian = (
  phone: string,
  relation: GuardianEntry["relation"],
  isPayer: boolean,
): GuardianEntry => ({
  key: newKey(),
  mode: "new",
  guardianId: null,
  fullName: "",
  phone,
  altPhone: "",
  preferredContact: "whatsapp",
  relation,
  isPayer,
  confirmDuplicatePhone: false,
  childrenCount: 0,
});

/** An existing guardian chosen from the lookup. */
const existing = (
  g: { id: string; fullName: string; phone: string },
  relation: GuardianEntry["relation"],
  isPayer: boolean,
  childrenCount: number,
): GuardianEntry => ({
  key: newKey(),
  mode: "existing",
  guardianId: g.id,
  fullName: g.fullName,
  phone: g.phone,
  altPhone: "",
  preferredContact: "whatsapp",
  relation,
  isPayer,
  confirmDuplicatePhone: false,
  childrenCount,
});

/**
 * The entries a lookup hit gives: the guardian, and the children's payer
 * when it is someone else (the new child joins the same payer).
 */
export function entriesFromLookup(hit: GuardianLookup): GuardianEntry[] {
  const count = hit.children.length;
  if (hit.isPayer || hit.payer === null)
    return [existing(hit.guardian, hit.relation, true, count)];
  return [
    existing(
      hit.payer,
      hit.relation === "mother" ? "father" : "other",
      true,
      count,
    ),
    existing(hit.guardian, hit.relation, false, count),
  ];
}
