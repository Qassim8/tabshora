/**
 * Students import from Excel (§5.4, §18.1). The browser reads the file and
 * checks each row with Zod; the service checks what needs the data (sections,
 * existing students and guardians, documents) and imports the valid rows in
 * one transaction.
 */
import { z } from "zod";
import { Gender, Id, IsoDate } from "./common";
import { CountryCode, DocumentType } from "./identity";
import { GuardianRelation } from "./students";

export const MAX_IMPORT_ROWS = 2000;

const text = z.string().trim();
const optional = text.nullable();

export const ImportIdentity = z.object({
  nationality: CountryCode.nullable(),
  documentType: DocumentType.nullable(),
  documentNumber: optional,
  issueDate: IsoDate.nullable(),
  expiryDate: IsoDate.nullable(),
  issuePlace: optional,
  placeOfBirth: optional,
  motherFullName: optional,
});
export type ImportIdentity = z.infer<typeof ImportIdentity>;

/** One row after the browser's checks (Arabic messages per field). */
export const ImportRowInput = z.object({
  /** Row number in the file, for messages and the error file. */
  rowNumber: z.int().positive(),
  firstName: text.min(2, "الاسم الأول مطلوب (حرفان على الأقل)"),
  fatherName: text.min(2, "اسم الأب مطلوب"),
  grandfatherName: optional,
  familyName: text.min(2, "اسم العائلة مطلوب"),
  gender: Gender,
  birthDate: IsoDate,
  phone: optional,
  notes: optional,
  gradeName: text.min(1, "الصف مطلوب"),
  sectionName: text.min(1, "الشعبة مطلوبة"),
  /** null = today in the branch. */
  startDate: IsoDate.nullable(),
  guardianName: text.min(2, "اسم ولي الأمر مطلوب"),
  guardianPhone: text.min(6, "هاتف ولي الأمر مطلوب"),
  guardianRelation: GuardianRelation,
  guardianAltPhone: optional,
  /** Only when the identity module is on and the caller may write identity. */
  identity: ImportIdentity.nullable(),
});
export type ImportRowInput = z.infer<typeof ImportRowInput>;

export const ImportBatchInput = z.object({
  branchId: Id,
  academicYearId: Id,
  rows: z
    .array(ImportRowInput)
    .min(1, "لا توجد صفوف للاستيراد")
    .max(MAX_IMPORT_ROWS, `الحد الأقصى ${MAX_IMPORT_ROWS} صف في الملف الواحد`),
});
export type ImportBatchInput = z.infer<typeof ImportBatchInput>;

export const ImportIssueLevel = z.enum(["error", "warning", "info"]);
export type ImportIssueLevel = z.infer<typeof ImportIssueLevel>;

export const ImportIssue = z.object({
  /** The column it is about (field key); null = the whole row. */
  field: z.string().nullable(),
  level: ImportIssueLevel,
  message: z.string(),
});
export type ImportIssue = z.infer<typeof ImportIssue>;

export const ImportRowResult = z.object({
  rowNumber: z.int(),
  issues: z.array(ImportIssue),
  /** The guardian this row will be linked to (same normalised phone). */
  existingGuardian: z.object({ id: Id, fullName: z.string() }).nullable(),
  /** An earlier row of the file with the same guardian phone (siblings). */
  siblingOfRow: z.int().nullable(),
});
export type ImportRowResult = z.infer<typeof ImportRowResult>;

export const ImportResult = z.object({
  created: z.int(),
  guardiansCreated: z.int(),
  /** Rows linked to a guardian already registered before the import. */
  linkedToExisting: z.int(),
  studentIds: z.array(Id),
});
export type ImportResult = z.infer<typeof ImportResult>;

export const rowStatus = (
  issues: readonly ImportIssue[],
): "valid" | "warning" | "error" =>
  issues.some((i) => i.level === "error")
    ? "error"
    : issues.some((i) => i.level === "warning")
      ? "warning"
      : "valid";
