import { z } from "zod";
import { AppError } from "@/shared/errors";
import { GuardianEntry, MAX_GUARDIANS } from "./guardianEntry";
import {
  Gender,
  IsoDate,
  PickupRestriction,
  hasSensitiveContent,
  type CountryCode,
  type RegisterStudentInput,
} from "@/shared/schemas";
import { toRegisterGuardian } from "./guardianEntry";
import { NAME_FIELDS, NAME_SHAPE, nameValuesToParts } from "./nameValues";
import { valuesToSensitive } from "./sensitiveValues";
import {
  hasIdentityContent,
  identityIssues,
  valuesToIdentity,
  type IdentityValues,
} from "./identityValues";

const IDENTITY_NAMES = [
  "nationality",
  "documentType",
  "documentNumber",
  "issueDate",
  "expiryDate",
  "issuePlace",
  "placeOfBirth",
  "motherFullName",
] as const;

const present =
  <T>() =>
  (v: T | null): v is T =>
    v !== null;

/** The registration form's values, step by step (analysis doc §5.3). */
export const makeRegisterSchema = (
  today: IsoDate,
  residenceCountry: CountryCode = "SA",
) =>
  z
    .object({
      /* step 1: the student */
      ...NAME_SHAPE,
      gender: Gender.nullable().refine(present<Gender>(), "اختر الجنس"),
      birthDate: IsoDate.nullable().refine(
        present<IsoDate>(),
        "أدخل تاريخ الميلاد",
      ),
      phone: z.string().trim(),
      notes: z.string().trim(),
      /* optional health information and private notes */
      allergies: z.string().trim(),
      chronicConditions: z.string().trim(),
      medications: z.string().trim(),
      pickupRestrictions: z.array(PickupRestriction),
      otherNotes: z.string().trim(),
      /* optional identity data (never blocks registration unless wrong) */
      photoAttachmentId: z.string().nullable(),
      nationality: z.string(),
      documentType: z.string(),
      documentNumber: z.string(),
      issueDate: IsoDate.nullable(),
      expiryDate: IsoDate.nullable(),
      issuePlace: z.string(),
      placeOfBirth: z.string(),
      motherFullName: z.string(),
      /* step 2: guardians */
      guardians: z
        .array(GuardianEntry)
        .min(1, "أضف ولي أمر واحداً على الأقل")
        .max(MAX_GUARDIANS, `الحد الأقصى ${MAX_GUARDIANS} أولياء أمور`),
      /* step 3: placement */
      stageId: z.string(),
      gradeId: z.string(),
      sectionId: z.string().min(1, "اختر الشعبة"),
      startDate: IsoDate.nullable().refine(
        present<IsoDate>(),
        "أدخل تاريخ بدء الدراسة",
      ),
      /* step 4: review */
      confirmDuplicateStudent: z.boolean(),
    })
    .superRefine((v, ctx) => {
      for (const issue of identityIssues(
        v as unknown as IdentityValues,
        residenceCountry,
      ))
        ctx.addIssue({
          code: "custom",
          path: [issue.path],
          message: issue.message,
        });
      if (v.birthDate && v.birthDate > today)
        ctx.addIssue({
          code: "custom",
          path: ["birthDate"],
          message: "تاريخ الميلاد لا يمكن أن يكون في المستقبل",
        });
      const payers = v.guardians.filter((g) => g.isPayer).length;
      if (v.guardians.length > 0 && payers !== 1)
        ctx.addIssue({
          code: "custom",
          path: ["guardians"],
          message: "حدّد ولي أمر واحداً فقط كدافع للرسوم",
        });
    });

export type RegisterFormInput = z.input<ReturnType<typeof makeRegisterSchema>>;
export type RegisterFormValues = z.output<
  ReturnType<typeof makeRegisterSchema>
>;

/** Fields validated when leaving each step. */
export const STEP_FIELDS: readonly (readonly (keyof RegisterFormInput)[])[] = [
  ["guardians"],
  [
    ...NAME_FIELDS,
    "gender",
    "birthDate",
    "phone",
    "notes",
    "pickupRestrictions",
    ...IDENTITY_NAMES,
    "sectionId",
    "startDate",
  ],
  [],
];

export const REGISTER_STEP_TITLES = [
  "ولي الأمر",
  "الطالب والصف",
  "الرسوم والحفظ",
] as const;

/**
 * Which step a failed save sends the user back to (DEC-028): the fees step
 * says so; guardian problems go to step 1; the student and class to step 2.
 */
export function stepOfSaveError(error: unknown): {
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
  const paths = Array.isArray(details)
    ? details.flatMap((d: unknown) =>
        typeof d === "object" &&
        d !== null &&
        Array.isArray((d as { path?: unknown }).path)
          ? [String((d as { path: unknown[] }).path[0])]
          : [],
      )
    : [];
  if (
    paths.includes("guardians") ||
    "guardianId" in rec ||
    /ولي (ال)?أمر|الهاتف/.test(message)
  )
    return { step: 0, message };
  return { step: 1, message };
}

export function toRegisterInput(
  v: RegisterFormValues,
  academicYearId: string,
  options: { includeSensitive: boolean; includeIdentity: boolean },
): RegisterStudentInput {
  const blank = (s: string) => (s === "" ? null : s);
  const sensitive = options.includeSensitive ? valuesToSensitive(v) : null;
  const hasSensitive = hasSensitiveContent(sensitive);
  const identityValues = v as unknown as IdentityValues;
  const identity =
    options.includeIdentity && hasIdentityContent(identityValues)
      ? valuesToIdentity(identityValues)
      : null;
  return {
    student: {
      ...nameValuesToParts(v),
      gender: v.gender,
      birthDate: v.birthDate,
      phone: blank(v.phone),
      photoAttachmentId: v.photoAttachmentId,
      notes: blank(v.notes),
    },
    guardians: v.guardians.map(toRegisterGuardian),
    placement: {
      academicYearId,
      sectionId: v.sectionId,
      startDate: v.startDate,
    },
    sensitive: hasSensitive ? sensitive : null,
    identity,
    confirmDuplicateStudent: v.confirmDuplicateStudent,
  };
}
