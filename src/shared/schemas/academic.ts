import { z } from "zod";
import { archiveFields, auditFields, Id, IsoDate, systemKeys } from "./common";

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

export const CreateAcademicYearInput = AcademicYear.omit({
  ...systemKeys,
  archivedAt: true,
}).refine((y) => y.startDate < y.endDate, {
  message: "تاريخ البداية يجب أن يسبق النهاية",
});
export type CreateAcademicYearInput = z.infer<typeof CreateAcademicYearInput>;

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

export const CreateSectionInput = Section.omit({
  ...systemKeys,
  archivedAt: true,
});
export type CreateSectionInput = z.infer<typeof CreateSectionInput>;
export const UpdateSectionInput = CreateSectionInput.partial();
export type UpdateSectionInput = z.infer<typeof UpdateSectionInput>;
