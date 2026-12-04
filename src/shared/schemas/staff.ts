import { z } from "zod";
import { auditFields, Gender, Id, IsoDate, systemKeys } from "./common";

export const EmployeeKind = z.enum([
  "teacher",
  "admin",
  "worker",
  "driver",
  "transport_supervisor",
]);
export type EmployeeKind = z.infer<typeof EmployeeKind>;

export const EmployeeStatus = z.enum(["active", "on_leave", "terminated"]);
export type EmployeeStatus = z.infer<typeof EmployeeStatus>;

export const Employee = z.object({
  id: Id,
  employeeNumber: z.string().min(1),
  fullName: z.string().min(2),
  gender: Gender,
  phone: z.string().nullable(),
  email: z.email().nullable(),
  branchId: Id,
  kind: EmployeeKind,
  jobTitle: z.string().min(1),
  specialty: z.string().nullable(),
  hireDate: IsoDate,
  status: EmployeeStatus,
  ...auditFields,
});
export type Employee = z.infer<typeof Employee>;

export const CreateEmployeeInput = Employee.omit({
  ...systemKeys,
  employeeNumber: true,
});
export type CreateEmployeeInput = z.infer<typeof CreateEmployeeInput>;
export const UpdateEmployeeInput = CreateEmployeeInput.partial();
export type UpdateEmployeeInput = z.infer<typeof UpdateEmployeeInput>;

/** Teacher -> section for a year. Subject is free text until Subject exists. */
export const TeacherAssignment = z.object({
  id: Id,
  employeeId: Id,
  sectionId: Id,
  academicYearId: Id,
  subjectName: z.string().nullable(),
  isHomeroom: z.boolean(),
  ...auditFields,
});
export type TeacherAssignment = z.infer<typeof TeacherAssignment>;
