/**
 * The full students export (§5.4, §13.3). The service gathers everything in
 * one call and leaves out any group the caller may not see; the browser only
 * lays it out in sheets.
 */
import { z } from "zod";
import { CurrencyCode, Id, IsoDate, IsoDateTime } from "./common";
import { AccountStanding } from "./views";
import { DocumentType } from "./identity";
import { Gender } from "./common";
import { GuardianRelation, StudentStatus } from "./students";

export const ExportGroup = z.enum([
  "basic",
  "enrollment",
  "guardians",
  "identity",
  "finance",
  "sensitive",
]);
export type ExportGroup = z.infer<typeof ExportGroup>;

/** Presets fill the choice; the user may still change it. */
export const EXPORT_PRESETS = {
  full: ["basic", "enrollment", "guardians", "identity", "finance", "sensitive"],
  admin: ["basic", "enrollment", "guardians"],
  accounting: ["basic", "enrollment", "guardians", "finance"],
} as const satisfies Record<string, readonly ExportGroup[]>;
export type ExportPreset = keyof typeof EXPORT_PRESETS;

export const ExportFinance = z.object({
  currency: CurrencyCode,
  grossMinor: z.int(),
  discountMinor: z.int(),
  paidMinor: z.int(),
  remainingMinor: z.int(),
  overdueMinor: z.int(),
});
export type ExportFinance = z.infer<typeof ExportFinance>;

export const StudentExportRow = z.object({
  studentId: Id,
  studentNumber: z.string(),
  firstName: z.string(),
  fatherName: z.string(),
  grandfatherName: z.string().nullable(),
  familyName: z.string(),
  fullName: z.string(),
  gender: Gender,
  birthDate: IsoDate,
  phone: z.string().nullable(),
  status: StudentStatus,
  branchName: z.string().nullable(),
  stageName: z.string().nullable(),
  gradeName: z.string().nullable(),
  sectionName: z.string().nullable(),
  enrollmentDate: IsoDate.nullable(),
  payerName: z.string().nullable(),
  payerRelation: GuardianRelation.nullable(),
  payerPhone: z.string().nullable(),
  /** «رقم ولي الأمر» (DEC-053). */
  payerNumber: z.string().nullable(),
  /** null: group not exported, or not allowed for this student's branch. */
  identity: z
    .object({
      nationality: z.string().nullable(),
      documentType: DocumentType.nullable(),
      documentNumber: z.string().nullable(),
      issueDate: IsoDate.nullable(),
      expiryDate: IsoDate.nullable(),
      issuePlace: z.string().nullable(),
      placeOfBirth: z.string().nullable(),
      motherFullName: z.string().nullable(),
    })
    .nullable(),
  /** One entry per currency, never summed across currencies. */
  finance: z.array(ExportFinance).nullable(),
  standing: AccountStanding.nullable(),
  sensitive: z
    .object({
      allergies: z.string().nullable(),
      chronicConditions: z.string().nullable(),
      medications: z.string().nullable(),
      pickupRestrictions: z.string().nullable(),
      otherNotes: z.string().nullable(),
    })
    .nullable(),
});
export type StudentExportRow = z.infer<typeof StudentExportRow>;

export const GuardianExportRow = z.object({
  studentNumber: z.string(),
  studentName: z.string(),
  guardianName: z.string(),
  relation: GuardianRelation,
  phone: z.string(),
  isPayer: z.boolean(),
  identity: z
    .object({
      nationality: z.string().nullable(),
      documentType: DocumentType.nullable(),
      documentNumber: z.string().nullable(),
    })
    .nullable(),
});
export type GuardianExportRow = z.infer<typeof GuardianExportRow>;

export const StudentExport = z.object({
  meta: z.object({
    schoolName: z.string(),
    /** null = every branch in the caller's scope. */
    branchName: z.string().nullable(),
    yearName: z.string(),
    /** Local date and time of the branch (or school) zone, for the title. */
    generatedAt: IsoDateTime,
    generatedLocal: z.string(),
    userName: z.string(),
  }),
  /** What was actually exported (groups the caller lacks are dropped). */
  groups: z.array(ExportGroup),
  /** Finance columns, one set per currency, with its decimals. */
  currencies: z.array(z.object({ code: CurrencyCode, decimals: z.int() })),
  students: z.array(StudentExportRow),
  guardians: z.array(GuardianExportRow),
});
export type StudentExport = z.infer<typeof StudentExport>;
