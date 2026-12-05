import { z } from "zod";
import { auditFields, Id, IsoDate } from "./common";

/** ISO 3166-1 alpha-2, upper case (`SA`, `SD`, `EG`). */
export const CountryCode = z
  .string()
  .regex(/^[A-Z]{2}$/, "رمز الدولة غير صالح (حرفان كبيران)");
export type CountryCode = z.infer<typeof CountryCode>;

export const DocumentType = z.enum([
  "national_id",
  "residence_permit",
  "passport",
  "birth_certificate",
  "other",
]);
export type DocumentType = z.infer<typeof DocumentType>;

const identityFields = {
  nationality: CountryCode.nullable(),
  documentType: DocumentType.nullable(),
  documentNumber: z.string().trim().min(1).nullable(),
  issueDate: IsoDate.nullable(),
  /** Optional: some documents do not expire. */
  expiryDate: IsoDate.nullable(),
  issuePlace: z.string().trim().min(1).nullable(),
  placeOfBirth: z.string().trim().min(1).nullable(),
  motherFullName: z.string().trim().min(1).nullable(),
};

/**
 * A student's identity data, in its own table behind the `student_identity`
 * resource (DEC-015). Never part of Student/StudentDetail: the services send
 * it only to users who may view it. The photo lives on Student.
 */
export const StudentIdentity = z.object({
  id: Id,
  studentId: Id,
  ...identityFields,
  ...auditFields,
});
export type StudentIdentity = z.infer<typeof StudentIdentity>;

export const UpdateStudentIdentityInput = z
  .object(identityFields)
  .refine((v) => !v.issueDate || !v.expiryDate || v.expiryDate >= v.issueDate, {
    path: ["expiryDate"],
    message: "تاريخ الانتهاء قبل تاريخ الإصدار",
  });
export type UpdateStudentIdentityInput = z.infer<
  typeof UpdateStudentIdentityInput
>;

/** The fields that count toward completeness (expiry is optional). */
export const IDENTITY_FIELDS = [
  "nationality",
  "documentType",
  "documentNumber",
  "issueDate",
  "issuePlace",
  "placeOfBirth",
  "motherFullName",
  "photo",
] as const;
export type IdentityField = (typeof IDENTITY_FIELDS)[number];
export const IdentityFieldSchema = z.enum(IDENTITY_FIELDS);

/** Guardian identity (the fathers' ID is asked by government platforms). */
export const guardianIdentityFields = {
  nationality: CountryCode.nullable().optional(),
  documentType: DocumentType.nullable().optional(),
  documentNumber: z.string().trim().min(1).nullable().optional(),
};
