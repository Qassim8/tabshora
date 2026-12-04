import { z } from "zod";
import { auditFields, Gender, Id, IsoDate, systemKeys } from "./common";

export const StudentStatus = z.enum([
  "active",
  "withdrawn",
  "graduated",
  "suspended",
]);
export type StudentStatus = z.infer<typeof StudentStatus>;

export const Student = z.object({
  id: Id,
  /** Unique within the school. */
  studentNumber: z.string().min(1),
  fullName: z.string().min(2),
  gender: Gender,
  birthDate: IsoDate,
  phone: z.string().nullable(),
  photoUrl: z.string().nullable(),
  status: StudentStatus,
  notes: z.string().nullable(),
  ...auditFields,
});
export type Student = z.infer<typeof Student>;

export const CreateStudentInput = Student.omit({
  ...systemKeys,
  studentNumber: true,
  status: true,
});
export type CreateStudentInput = z.infer<typeof CreateStudentInput>;
export const UpdateStudentInput = CreateStudentInput.partial();
export type UpdateStudentInput = z.infer<typeof UpdateStudentInput>;

export const PreferredContact = z.enum(["phone", "whatsapp", "sms", "email"]);

export const Guardian = z.object({
  id: Id,
  fullName: z.string().min(2),
  phone: z.string().min(6),
  altPhone: z.string().nullable(),
  email: z.email().nullable(),
  address: z.string().nullable(),
  preferredContact: PreferredContact,
  ...auditFields,
});
export type Guardian = z.infer<typeof Guardian>;

export const CreateGuardianInput = Guardian.omit(systemKeys);
export type CreateGuardianInput = z.infer<typeof CreateGuardianInput>;
export const UpdateGuardianInput = CreateGuardianInput.partial();
export type UpdateGuardianInput = z.infer<typeof UpdateGuardianInput>;

export const GuardianRelation = z.enum([
  "father",
  "mother",
  "brother",
  "sister",
  "uncle",
  "aunt",
  "grandparent",
  "other",
]);
export type GuardianRelation = z.infer<typeof GuardianRelation>;

/** Join table student <-> guardian. */
export const StudentGuardian = z.object({
  id: Id,
  studentId: Id,
  guardianId: Id,
  relation: GuardianRelation,
  isPayer: z.boolean(),
  isPrimaryContact: z.boolean(),
  ...auditFields,
});
export type StudentGuardian = z.infer<typeof StudentGuardian>;

export const LinkGuardianInput = StudentGuardian.omit(systemKeys);
export type LinkGuardianInput = z.infer<typeof LinkGuardianInput>;

export const EnrollmentStatus = z.enum([
  "active",
  "transferred",
  "withdrawn",
  "promoted",
  "graduated",
]);
export type EnrollmentStatus = z.infer<typeof EnrollmentStatus>;

/** A student's placement in one section for one academic year. */
export const Enrollment = z.object({
  id: Id,
  studentId: Id,
  academicYearId: Id,
  sectionId: Id,
  branchId: Id,
  status: EnrollmentStatus,
  startDate: IsoDate,
  endDate: IsoDate.nullable(),
  endReason: z.string().nullable(),
  ...auditFields,
});
export type Enrollment = z.infer<typeof Enrollment>;

export const CreateEnrollmentInput = Enrollment.pick({
  studentId: true,
  academicYearId: true,
  sectionId: true,
  startDate: true,
});
export type CreateEnrollmentInput = z.infer<typeof CreateEnrollmentInput>;

/** Registration form: student + guardian (new or existing) + placement. */
export const RegisterStudentInput = z.object({
  student: CreateStudentInput,
  guardian: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("existing"), guardianId: Id }),
    z.object({ mode: z.literal("new"), data: CreateGuardianInput }),
  ]),
  relation: GuardianRelation,
  isPayer: z.boolean(),
  placement: CreateEnrollmentInput.omit({ studentId: true }),
});
export type RegisterStudentInput = z.infer<typeof RegisterStudentInput>;
