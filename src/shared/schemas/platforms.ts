import { z } from "zod";
import { auditFields, Gender, Id, IsoDate, IsoDateTime } from "./common";
import { StudentIdentity } from "./identity";

/**
 * Where a platform field's value comes from. Names are separate parts (a
 * platform usually asks first/father/grandfather/family in different boxes).
 */
export const PlatformSource = z.enum([
  "studentNumber",
  "firstName",
  "fatherName",
  "grandfatherName",
  "familyName",
  "fullName",
  "gender",
  "birthDate",
  "nationality",
  "nationalityCode",
  "documentType",
  "documentNumber",
  "issueDate",
  "expiryDate",
  "issuePlace",
  "placeOfBirth",
  "motherFullName",
  "gradeName",
  "sectionName",
  "guardianName",
  "guardianPhone",
  "guardianDocumentNumber",
]);
export type PlatformSource = z.infer<typeof PlatformSource>;

/** How the value is written for copying. Digits are always Latin. */
export const CopyFormat = z.enum([
  "text",
  "date_iso", // 2018-01-15
  "date_dmy", // 15/01/2018
  "phone_local", // 0501234567
  "phone_e164", // +966501234567
]);
export type CopyFormat = z.infer<typeof CopyFormat>;

/** One box on the external platform, in the platform's own order. */
export const PlatformField = z.object({
  id: Id,
  source: PlatformSource,
  /** The label as the platform shows it (what the employee looks for). */
  label: z.string().trim().min(1, "اكتب اسم الحقل كما يظهر في المنصة"),
  format: CopyFormat,
  /** Must have a value before the student can be marked entered with Enter. */
  required: z.boolean(),
});
export type PlatformField = z.infer<typeof PlatformField>;

/** A government or exam platform whose data the school keys in by hand. */
export const ExternalPlatform = z.object({
  id: Id,
  name: z.string().trim().min(2, "اكتب اسم المنصة"),
  /** Order = the order on the platform; position in the array. */
  fields: z.array(PlatformField),
  archivedAt: IsoDateTime.nullable(),
  ...auditFields,
});
export type ExternalPlatform = z.infer<typeof ExternalPlatform>;

export const SavePlatformInput = z.object({
  name: z.string().trim().min(2, "اكتب اسم المنصة"),
  fields: z
    .array(PlatformField.omit({ id: true }))
    .min(1, "أضف حقلاً واحداً على الأقل")
    .max(60),
});
export type SavePlatformInput = z.infer<typeof SavePlatformInput>;

export const RegistrationStatus = z.enum(["pending", "entered", "needs_fix"]);
export type RegistrationStatus = z.infer<typeof RegistrationStatus>;

/**
 * A student's entry on one platform for one year. A student with no row is
 * "pending". The soft lock (`lockedBy`/`lockedAt`) tells colleagues someone
 * is keying this student in right now; it expires on its own.
 */
export const ExternalRegistration = z.object({
  id: Id,
  studentId: Id,
  academicYearId: Id,
  platformId: Id,
  status: RegistrationStatus,
  /** The number the platform gave back, to find the record later. */
  externalReference: z.string().trim().min(1).nullable(),
  /** Why it needs a fix (required with needs_fix). */
  note: z.string().trim().min(1).nullable(),
  enteredBy: Id.nullable(),
  enteredAt: IsoDateTime.nullable(),
  lockedBy: Id.nullable(),
  lockedAt: IsoDateTime.nullable(),
  ...auditFields,
});
export type ExternalRegistration = z.infer<typeof ExternalRegistration>;

/** Who keys in which section, per platform and year. */
export const PlatformAssignment = z.object({
  id: Id,
  platformId: Id,
  academicYearId: Id,
  sectionId: Id,
  userId: Id,
  ...auditFields,
});
export type PlatformAssignment = z.infer<typeof PlatformAssignment>;

export const MarkRegistrationInput = z
  .object({
    status: RegistrationStatus,
    externalReference: z.string().trim().nullable(),
    note: z.string().trim().nullable(),
  })
  .refine((v) => v.status !== "needs_fix" || !!v.note, {
    path: ["note"],
    message: "اكتب سبب الحاجة إلى التصحيح",
  });
export type MarkRegistrationInput = z.infer<typeof MarkRegistrationInput>;

/** How long a soft lock holds without being renewed. */
export const LOCK_MINUTES = 10;

/* ---------- read models for the entry assistant ---------- */

export const PlatformQueueRow = z.object({
  studentId: Id,
  studentNumber: z.string(),
  fullName: z.string(),
  photoAttachmentId: Id.nullable(),
  sectionId: Id.nullable(),
  sectionName: z.string().nullable(),
  gradeName: z.string().nullable(),
  status: RegistrationStatus,
  externalReference: z.string().nullable(),
  note: z.string().nullable(),
  /** Platform fields this student has no value for yet. */
  missingCount: z.int().nonnegative(),
  /** Someone else is keying this student in right now. */
  lockedByName: z.string().nullable(),
});
export type PlatformQueueRow = z.infer<typeof PlatformQueueRow>;

export const SectionEntryProgress = z.object({
  sectionId: Id,
  sectionName: z.string(),
  gradeName: z.string(),
  assignedTo: z.object({ id: Id, name: z.string() }).nullable(),
  total: z.int().nonnegative(),
  entered: z.int().nonnegative(),
  needsFix: z.int().nonnegative(),
  pending: z.int().nonnegative(),
  percent: z.int().min(0).max(100),
});
export type SectionEntryProgress = z.infer<typeof SectionEntryProgress>;

export const PlatformQueue = z.object({
  /** In class order; the "next student" follows this order. */
  rows: z.array(PlatformQueueRow),
  sections: z.array(SectionEntryProgress),
  /** Over every student in scope (not only the filtered ones). */
  total: z.object({
    total: z.int().nonnegative(),
    entered: z.int().nonnegative(),
    needsFix: z.int().nonnegative(),
    pending: z.int().nonnegative(),
    percent: z.int().min(0).max(100),
  }),
});
export type PlatformQueue = z.infer<typeof PlatformQueue>;

/** What the one-student screen needs: raw data, formatting is done on screen. */
export const PlatformEntry = z.object({
  platform: ExternalPlatform,
  studentId: Id,
  photoAttachmentId: Id.nullable(),
  context: z.object({
    student: z.object({
      studentNumber: z.string(),
      firstName: z.string(),
      fatherName: z.string(),
      grandfatherName: z.string().nullable(),
      familyName: z.string(),
      fullName: z.string(),
      gender: Gender,
      birthDate: IsoDate,
      gradeName: z.string().nullable(),
      sectionName: z.string().nullable(),
    }),
    identity: StudentIdentity.pick({
      nationality: true,
      documentType: true,
      documentNumber: true,
      issueDate: true,
      expiryDate: true,
      issuePlace: true,
      placeOfBirth: true,
      motherFullName: true,
    }).nullable(),
    guardian: z
      .object({
        fullName: z.string(),
        phone: z.string(),
        documentNumber: z.string().nullable().optional(),
      })
      .nullable(),
  }),
  registration: ExternalRegistration.nullable(),
});
export type PlatformEntry = z.infer<typeof PlatformEntry>;

/** One line of the student profile: status on each platform. */
export const StudentPlatformStatus = z.object({
  platformId: Id,
  platformName: z.string(),
  status: RegistrationStatus,
  externalReference: z.string().nullable(),
  note: z.string().nullable(),
  enteredAt: IsoDateTime.nullable(),
});
export type StudentPlatformStatus = z.infer<typeof StudentPlatformStatus>;
