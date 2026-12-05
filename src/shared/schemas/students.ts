import { z } from "zod";
import { auditFields, Gender, Id, IsoDate, systemKeys } from "./common";
import { isE164 } from "../phone";
import { guardianIdentityFields, UpdateStudentIdentityInput } from "./identity";

export const StudentStatus = z.enum([
  "active",
  "withdrawn",
  "graduated",
  "suspended",
]);
export type StudentStatus = z.infer<typeof StudentStatus>;

/** Stored phone numbers are always E.164 (`+966501234567`), see shared/phone. */
const StoredPhone = z.string().refine(isE164, "رقم الهاتف غير صالح");

export const Student = z.object({
  id: Id,
  /** Unique within the school. */
  studentNumber: z.string().min(1),
  firstName: z.string().trim().min(1, "اكتب الاسم الأول"),
  fatherName: z.string().trim().min(1, "اكتب اسم الأب"),
  /** Optional: not every school or platform asks for it. */
  grandfatherName: z.string().trim().min(1).nullable(),
  familyName: z.string().trim().min(1, "اكتب اسم العائلة"),
  /**
   * Derived from the four parts, never typed (shared/names). In PostgreSQL a
   * generated column (`GENERATED ALWAYS AS (...) STORED`), see DEC-016.
   */
  fullName: z.string().min(2),
  gender: Gender,
  birthDate: IsoDate,
  phone: StoredPhone.nullable(),
  /** An Attachment (JPG/PNG, 4:5). Visible to anyone who can see the student. */
  photoAttachmentId: Id.nullable(),
  status: StudentStatus,
  notes: z.string().nullable(),
  ...auditFields,
});
export type Student = z.infer<typeof Student>;

export const CreateStudentInput = Student.omit({
  ...systemKeys,
  studentNumber: true,
  status: true,
  fullName: true,
}).extend({
  /** As typed; the service normalises it (shared/phone) before storing. */
  phone: z.string().nullable(),
});
export type CreateStudentInput = z.infer<typeof CreateStudentInput>;
export const UpdateStudentInput = CreateStudentInput.partial();
export type UpdateStudentInput = z.infer<typeof UpdateStudentInput>;

export const PreferredContact = z.enum(["phone", "whatsapp", "sms", "email"]);
export type PreferredContact = z.infer<typeof PreferredContact>;

export const Guardian = z.object({
  id: Id,
  fullName: z.string().min(2),
  phone: StoredPhone,
  altPhone: StoredPhone.nullable(),
  email: z.email().nullable(),
  address: z.string().nullable(),
  preferredContact: PreferredContact,
  /**
   * Identity fields: the services send them only to users with
   * `student_identity:view`; for everyone else the keys are absent.
   */
  ...guardianIdentityFields,
  ...auditFields,
});
export type Guardian = z.infer<typeof Guardian>;

/**
 * What a form or API client sends: numbers as typed. The service normalises
 * them (shared/phone) with the branch/school country code before storing.
 */
export const CreateGuardianInput = Guardian.omit(systemKeys).extend({
  phone: z.string().min(6, "رقم الهاتف غير صالح"),
  altPhone: z.string().min(6, "رقم الهاتف غير صالح").nullable(),
});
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

/** Someone who must not collect the student, and why. */
export const PickupRestriction = z.object({
  personName: z.string().trim().min(2, "اكتب اسم الشخص"),
  reason: z.string().trim().min(2, "اكتب السبب"),
});
export type PickupRestriction = z.infer<typeof PickupRestriction>;

/**
 * Health information and private notes, all optional. Their own table and
 * resource (`student_sensitive`): the services never include them in
 * Student/StudentDetail, only in the dedicated `getSensitive` call for users
 * who may view them (DEC-012).
 */
export const StudentSensitive = z.object({
  id: Id,
  studentId: Id,
  allergies: z.string().nullable(),
  chronicConditions: z.string().nullable(),
  medications: z.string().nullable(),
  /** jsonb in PostgreSQL; empty list when there is none. */
  pickupRestrictions: z.array(PickupRestriction),
  otherNotes: z.string().nullable(),
  ...auditFields,
});
export type StudentSensitive = z.infer<typeof StudentSensitive>;

export const UpdateStudentSensitiveInput = StudentSensitive.pick({
  allergies: true,
  chronicConditions: true,
  medications: true,
  pickupRestrictions: true,
  otherNotes: true,
});
export type UpdateStudentSensitiveInput = z.infer<
  typeof UpdateStudentSensitiveInput
>;

/** True when any of the optional fields holds something. */
export const hasSensitiveContent = (
  v: UpdateStudentSensitiveInput | null,
): boolean =>
  v !== null &&
  (v.pickupRestrictions.length > 0 ||
    [v.allergies, v.chronicConditions, v.medications, v.otherNotes].some(
      (x) => x !== null && x.trim() !== "",
    ));

export const MAX_GUARDIANS_PER_STUDENT = 6;

/** One guardian in the registration form: existing record or a new one. */
export const RegisterGuardianInput = z.object({
  guardian: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("existing"), guardianId: Id }),
    z.object({
      mode: z.literal("new"),
      data: CreateGuardianInput,
      /**
       * The user saw the existing guardian with this phone and chose to
       * create a separate record anyway (analysis doc §5.2).
       */
      confirmDuplicatePhone: z.boolean().default(false),
    }),
  ]),
  relation: GuardianRelation,
  isPayer: z.boolean(),
  isPrimaryContact: z.boolean().default(false),
});
export type RegisterGuardianInput = z.infer<typeof RegisterGuardianInput>;

/**
 * Registration: student + guardians (at least one, exactly one payer) +
 * placement in a section. One operation: all of it or nothing.
 */
export const RegisterStudentInput = z
  .object({
    student: CreateStudentInput,
    guardians: z
      .array(RegisterGuardianInput)
      .min(1, "أضف ولي أمر واحداً على الأقل")
      .max(MAX_GUARDIANS_PER_STUDENT),
    placement: CreateEnrollmentInput.omit({ studentId: true }),
    /** Needs `student_sensitive:update`; ignored fields are rejected, not dropped. */
    sensitive: UpdateStudentSensitiveInput.nullable().default(null),
    /** Needs `student_identity:update`; same rule as `sensitive`. */
    identity: UpdateStudentIdentityInput.nullable().default(null),
    /** The user saw a student with the same name and birth date and went on. */
    confirmDuplicateStudent: z.boolean().default(false),
  })
  .refine((v) => v.guardians.filter((g) => g.isPayer).length === 1, {
    path: ["guardians"],
    message: "يجب تحديد ولي أمر واحد فقط كدافع للرسوم",
  })
  .refine((v) => v.guardians.filter((g) => g.isPrimaryContact).length <= 1, {
    path: ["guardians"],
    message: "جهة اتصال أساسية واحدة فقط",
  });
export type RegisterStudentInput = z.input<typeof RegisterStudentInput>;
export type RegisterStudentData = z.output<typeof RegisterStudentInput>;

/** Link an existing guardian to a student (edit flow). */
export const AddGuardianLinkInput = z.object({
  guardian: RegisterGuardianInput.shape.guardian,
  relation: GuardianRelation,
  isPrimaryContact: z.boolean().default(false),
});
export type AddGuardianLinkInput = z.input<typeof AddGuardianLinkInput>;
