import { z } from "zod";
import { AppError } from "@/shared/errors";
import { normalizePhone } from "@/shared/phone";
import {
  Gender,
  GuardianRelation,
  IsoDate,
  PreferredContact,
  hasSensitiveContent,
  type FamilyChildInput,
  type FamilyFeesInput,
  type Id,
  type RegisterFamilyInput,
} from "@/shared/schemas";
import { NAME_SHAPE, nameValuesToParts } from "../forms/nameValues";
import { EMPTY_SENSITIVE, valuesToSensitive } from "../forms/sensitiveValues";

/** The screen's limit; the service itself has none. */
export const MAX_CHILDREN = 5;

export const newKey = (): string => crypto.randomUUID();

const present =
  <T>() =>
  (v: T | null): v is T =>
    v !== null;

const GuardianValues = z
  .object({
    mode: z.enum(["new", "existing"]),
    /** Existing guardian: the record picked, or the one the phone matched. */
    guardianId: z.string().nullable(),
    fullName: z.string().trim(),
    phone: z.string().trim(),
    altPhone: z.string().trim(),
    /** How they want to be reached; the e-mail is asked for only with it. */
    preferredContact: PreferredContact,
    email: z.string().trim(),
    relation: GuardianRelation,
    /** The phone is another guardian's and the user kept it on purpose. */
    confirmDuplicatePhone: z.boolean(),
    /** For display (existing guardians). */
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
    if (g.fullName.length < 2)
      ctx.addIssue({
        code: "custom",
        path: ["fullName"],
        message: "اكتب اسم ولي الأمر",
      });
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
        message: "الرقم الآخر غير صالح (مثل 0501234567)",
      });
    if (
      g.preferredContact === "email" &&
      !z.email().safeParse(g.email).success
    )
      ctx.addIssue({
        code: "custom",
        path: ["email"],
        message: "اكتب بريداً إلكترونياً صحيحاً، أو اختر وسيلة تواصل أخرى",
      });
  });

/** A row left empty is ignored; a half-filled one is asked to be finished. */
const RestrictionValues = z
  .object({ personName: z.string().trim(), reason: z.string().trim() })
  .superRefine((r, ctx) => {
    if (r.personName === "" && r.reason === "") return;
    if (r.personName.length < 2)
      ctx.addIssue({
        code: "custom",
        path: ["personName"],
        message: "اكتب اسم الشخص",
      });
    if (r.reason.length < 2)
      ctx.addIssue({ code: "custom", path: ["reason"], message: "اكتب السبب" });
  });

const SensitiveFormValues = z.object({
  allergies: z.string(),
  chronicConditions: z.string(),
  medications: z.string(),
  pickupRestrictions: z.array(RestrictionValues),
  otherNotes: z.string(),
});

const ChildValues = z.object({
  key: z.string(),
  ...NAME_SHAPE,
  gender: Gender.nullable().refine(present<Gender>(), "اختر الجنس"),
  birthDate: IsoDate.nullable().refine(
    present<IsoDate>(),
    "أدخل تاريخ الميلاد",
  ),
  sectionId: z.string().min(1, "اختر الصف والشعبة"),
  startDate: IsoDate.nullable().refine(
    present<IsoDate>(),
    "أدخل تاريخ بدء الدراسة",
  ),
  /** Same name and birth date as a registered student, and the user went on. */
  confirmDuplicateStudent: z.boolean(),
  /** Health and pickup (DEC-053), all optional; needs `student_sensitive:update`. */
  sensitive: SensitiveFormValues,
});

export const makeFamilySchema = (today: IsoDate) =>
  z
    .object({
      guardian: GuardianValues,
      /** Another guardian of the same children; never the payer (DEC-053). */
      otherGuardian: GuardianValues.nullable(),
      children: z
        .array(ChildValues)
        .min(1, "أضف ابناً واحداً على الأقل")
        .max(MAX_CHILDREN, `الحد الأقصى ${MAX_CHILDREN} أبناء في المرة الواحدة`),
    })
    .superRefine((v, ctx) => {
      const o = v.otherGuardian;
      if (o && o.mode === "existing" && v.guardian.mode === "existing") {
        if (o.guardianId && o.guardianId === v.guardian.guardianId)
          ctx.addIssue({
            code: "custom",
            path: ["otherGuardian", "guardianId"],
            message: "هذا هو ولي الأمر نفسه. اختر شخصاً آخر أو احذف هذه الخانة.",
          });
      } else if (o && o.mode === "new" && v.guardian.mode === "new") {
        const phone = normalizePhone(o.phone);
        if (phone !== null && phone === normalizePhone(v.guardian.phone))
          ctx.addIssue({
            code: "custom",
            path: ["otherGuardian", "phone"],
            message: "هذا رقم ولي الأمر الأول. اكتب رقم الشخص الآخر.",
          });
      }
      v.children.forEach((c, i) => {
        if (c.birthDate && c.birthDate > today)
          ctx.addIssue({
            code: "custom",
            path: ["children", i, "birthDate"],
            message: "تاريخ الميلاد لا يمكن أن يكون في المستقبل",
          });
      });
    });

export type FamilyFormInput = z.input<ReturnType<typeof makeFamilySchema>>;
export type FamilyFormValues = z.output<ReturnType<typeof makeFamilySchema>>;
export type ChildFormValues = FamilyFormValues["children"][number];
export type GuardianFormValues = FamilyFormInput["guardian"];

export const FAMILY_STEP_TITLES = [
  "ولي الأمر",
  "الأبناء",
  "الرسوم وخطة الدفع",
] as const;

/** Fields validated when leaving each step. */
export const FAMILY_STEP_FIELDS: readonly (readonly (keyof FamilyFormInput)[])[] =
  [["guardian", "otherGuardian"], ["children"], []];

export const blankChild = (today: IsoDate): FamilyFormInput["children"][number] => ({
  key: newKey(),
  firstName: "",
  fatherName: "",
  grandfatherName: "",
  familyName: "",
  gender: null,
  birthDate: null,
  sectionId: "",
  startDate: today,
  confirmDuplicateStudent: false,
  sensitive: { ...EMPTY_SENSITIVE, pickupRestrictions: [] },
});

export const blankGuardian = (
  relation: GuardianRelation = "father",
): GuardianFormValues => ({
  mode: "new",
  guardianId: null,
  fullName: "",
  phone: "",
  altPhone: "",
  preferredContact: "whatsapp",
  email: "",
  relation,
  confirmDuplicatePhone: false,
  childrenCount: 0,
});

/** «محمد سعد الحربي» as a father gives the child «… محمد سعد الحربي». */
export function namesFromFather(fullName: string) {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length < 2) return null;
  return {
    fatherName: parts[0] ?? "",
    grandfatherName: parts.length >= 3 ? (parts[1] ?? "") : "",
    familyName: parts[parts.length - 1] ?? "",
  };
}

/** What the service receives for one child. */
export function toChildInput(
  c: ChildFormValues,
  academicYearId: Id,
): FamilyChildInput {
  const sensitive = valuesToSensitive(c.sensitive);
  return {
    student: {
      ...nameValuesToParts(c),
      gender: c.gender,
      birthDate: c.birthDate,
      phone: null,
      photoAttachmentId: null,
      notes: null,
    },
    placement: {
      academicYearId,
      sectionId: c.sectionId,
      startDate: c.startDate,
    },
    sensitive: hasSensitiveContent(sensitive) ? sensitive : null,
    identity: null,
    confirmDuplicateStudent: c.confirmDuplicateStudent,
  };
}

/** The guardian picked, or the one typed in. */
const toGuardianInput = (
  g: FamilyFormValues["guardian"],
): RegisterFamilyInput["guardian"] =>
  g.mode === "existing"
    ? { mode: "existing", guardianId: g.guardianId ?? "" }
    : {
        mode: "new",
        confirmDuplicatePhone: g.confirmDuplicatePhone,
        data: {
          fullName: g.fullName,
          phone: g.phone,
          altPhone: g.altPhone === "" ? null : g.altPhone,
          email: g.preferredContact === "email" ? g.email : null,
          address: null,
          preferredContact: g.preferredContact,
        },
      };

export function toFamilyInput(
  v: FamilyFormValues,
  academicYearId: Id,
  fees: FamilyFeesInput | null,
  idempotencyKey: string,
): RegisterFamilyInput {
  return {
    idempotencyKey,
    guardian: toGuardianInput(v.guardian),
    relation: v.guardian.relation,
    otherGuardian: v.otherGuardian && {
      guardian: toGuardianInput(v.otherGuardian),
      relation: v.otherGuardian.relation,
    },
    children: v.children.map((c) => toChildInput(c, academicYearId)),
    fees,
  };
}

/**
 * Which step a failed save sends the user back to: the fees step says so; a
 * guardian or phone problem goes to step 1; the children and classes to 2.
 */
export function stepOfFamilySaveError(error: unknown): {
  step: 0 | 1 | 2;
  message: string;
} {
  const message =
    error instanceof Error ? error.message : "لم يُحفظ التسجيل. أعد المحاولة.";
  const details: unknown =
    error instanceof AppError ? error.details : undefined;
  const rec =
    typeof details === "object" && details !== null
      ? (details as Record<string, unknown>)
      : {};
  if (rec.step === "fees") return { step: 2, message };
  if ("guardianId" in rec || /ولي (ال)?أمر|الهاتف|الرقم البديل/.test(message))
    return { step: 0, message };
  return { step: 1, message };
}
