import { z } from "zod";
import { archiveFields, auditFields, Id, IsoDate } from "./common";

export const AcademicYear = z.object({
  id: Id,
  name: z.string().min(1),
  startDate: IsoDate,
  endDate: IsoDate,
  isCurrent: z.boolean(),
  ...auditFields,
  ...archiveFields,
});
export type AcademicYear = z.infer<typeof AcademicYear>;

export const Term = z.object({
  id: Id,
  academicYearId: Id,
  name: z.string().min(1),
  order: z.int().min(1),
  startDate: IsoDate,
  endDate: IsoDate,
  ...auditFields,
});
export type Term = z.infer<typeof Term>;

export const Stage = z.object({
  id: Id,
  name: z.string().min(1),
  order: z.int().min(1),
  ...auditFields,
  ...archiveFields,
});
export type Stage = z.infer<typeof Stage>;

export const Grade = z.object({
  id: Id,
  stageId: Id,
  name: z.string().min(1),
  order: z.int().min(1),
  ...auditFields,
  ...archiveFields,
});
export type Grade = z.infer<typeof Grade>;

export const SectionGender = z.enum(["mixed", "boys", "girls"]);
export type SectionGender = z.infer<typeof SectionGender>;

export const Section = z.object({
  id: Id,
  branchId: Id,
  academicYearId: Id,
  gradeId: Id,
  name: z.string().min(1),
  capacity: z.int().positive().nullable(),
  gender: SectionGender,
  homeroomEmployeeId: Id.nullable(),
  room: z.string().nullable(),
  ...auditFields,
  ...archiveFields,
});
export type Section = z.infer<typeof Section>;

/* ---------- inputs of the setup screens ---------- */

const name = (what: string) =>
  z.string().trim().min(1, `اكتب ${what}`).max(80, "الاسم طويل");

export const TermInput = z.object({
  name: name("اسم الفترة"),
  startDate: IsoDate,
  endDate: IsoDate,
});
export type TermInput = z.infer<typeof TermInput>;

/** Create or edit a year with its (optional) terms. Overlaps: shared/academicSetup. */
export const AcademicYearInput = z.object({
  name: name("اسم العام"),
  startDate: IsoDate,
  endDate: IsoDate,
  terms: z.array(TermInput),
});
export type AcademicYearInput = z.infer<typeof AcademicYearInput>;

export const StageInput = z.object({ name: name("اسم المرحلة") });
export type StageInput = z.infer<typeof StageInput>;

export const GradeInput = z.object({
  stageId: Id,
  name: name("اسم الصف"),
});
export type GradeInput = z.infer<typeof GradeInput>;

const capacity = z
  .int("السعة رقم صحيح")
  .positive("السعة أكبر من صفر")
  .max(500, "السعة كبيرة")
  .nullable();

export const SectionInput = z.object({
  branchId: Id,
  academicYearId: Id,
  gradeId: Id,
  name: name("اسم الشعبة"),
  capacity,
  gender: SectionGender,
  room: z.string().trim().max(40, "الاسم طويل").nullable(),
});
export type SectionInput = z.infer<typeof SectionInput>;

/** What may change after creation (the grade, branch and year are fixed). */
export const UpdateSectionInput = SectionInput.pick({
  name: true,
  capacity: true,
  gender: true,
  room: true,
});
export type UpdateSectionInput = z.infer<typeof UpdateSectionInput>;

/** "Add N sections to this grade". */
export const AddSectionsInput = z.object({
  branchId: Id,
  academicYearId: Id,
  gradeId: Id,
  count: z
    .int()
    .min(1, "أضف شعبة واحدة على الأقل")
    .max(10, "حتى 10 شعب مرة واحدة"),
  gender: SectionGender,
  capacity,
});
export type AddSectionsInput = z.infer<typeof AddSectionsInput>;

/** Copy a branch's section structure (no students) from one year to another. */
export const CopySectionsInput = z.object({
  branchId: Id,
  fromYearId: Id,
  toYearId: Id,
});
export type CopySectionsInput = z.infer<typeof CopySectionsInput>;
