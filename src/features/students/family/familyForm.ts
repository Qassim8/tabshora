import { z } from "zod";
import { AppError } from "@/shared/errors";
import { normalizePhone } from "@/shared/phone";
import {
  AdmissionKind,
  Gender,
  GuardianRelation,
  IsoDate,
  type FamilyChildInput,
  type FamilyFeesInput,
  type Id,
  type RegisterFamilyInput,
} from "@/shared/schemas";
import { NAME_SHAPE, nameValuesToParts } from "../forms/nameValues";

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
        message: "الرقم البديل غير صالح",
      });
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
  admission: AdmissionKind,
  startDate: IsoDate.nullable().refine(
    present<IsoDate>(),
    "أدخل تاريخ بدء الدراسة",
  ),
  /** Same name and birth date as a registered student, and the user went on. */
  confirmDuplicateStudent: z.boolean(),
});

export const makeFamilySchema = (today: IsoDate) =>
  z
    .object({
      guardian: GuardianValues,
      children: z
        .array(ChildValues)
        .min(1, "أضف ابناً واحداً على الأقل")
        .max(MAX_CHILDREN, `الحد الأقصى ${MAX_CHILDREN} أبناء في المرة الواحدة`),
    })
    .superRefine((v, ctx) => {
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

export const FAMILY_STEP_TITLES = [
  "ولي الأمر",
  "الأبناء",
  "الرسوم وخطة الدفع",
] as const;

/** Fields validated when leaving each step. */
export const FAMILY_STEP_FIELDS: readonly (readonly (keyof FamilyFormInput)[])[] =
  [["guardian"], ["children"], []];

export const blankChild = (today: IsoDate): FamilyFormInput["children"][number] => ({
  key: newKey(),
  firstName: "",
  fatherName: "",
  grandfatherName: "",
  familyName: "",
  gender: null,
  birthDate: null,
  sectionId: "",
  admission: "new",
  startDate: today,
  confirmDuplicateStudent: false,
});

export const blankGuardian = (): FamilyFormInput["guardian"] => ({
  mode: "new",
  guardianId: null,
  fullName: "",
  phone: "",
  altPhone: "",
  relation: "father",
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
    admission: c.admission,
    sensitive: null,
    identity: null,
    confirmDuplicateStudent: c.confirmDuplicateStudent,
  };
}

export function toFamilyInput(
  v: FamilyFormValues,
  academicYearId: Id,
  fees: FamilyFeesInput | null,
  idempotencyKey: string,
): RegisterFamilyInput {
  const g = v.guardian;
  return {
    idempotencyKey,
    guardian:
      g.mode === "existing"
        ? { mode: "existing", guardianId: g.guardianId ?? "" }
        : {
            mode: "new",
            confirmDuplicatePhone: g.confirmDuplicatePhone,
            data: {
              fullName: g.fullName,
              phone: g.phone,
              altPhone: g.altPhone === "" ? null : g.altPhone,
              email: null,
              address: null,
              preferredContact: "whatsapp",
            },
          },
    relation: g.relation,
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
  if ("guardianId" in rec || /ولي (ال)?أمر|الهاتف/.test(message))
    return { step: 0, message };
  return { step: 1, message };
}
