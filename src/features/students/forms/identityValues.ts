import { checkDocument } from "@/shared/identity";
import type {
  CountryCode,
  DocumentType,
  IsoDate,
  StudentIdentity,
  UpdateStudentIdentityInput,
} from "@/shared/schemas";

/** Identity fields as a form holds them: "" for empty selects/text. */
export type IdentityValues = {
  nationality: CountryCode | "";
  documentType: DocumentType | "";
  documentNumber: string;
  issueDate: IsoDate | null;
  expiryDate: IsoDate | null;
  issuePlace: string;
  placeOfBirth: string;
  motherFullName: string;
};

export const EMPTY_IDENTITY: IdentityValues = {
  nationality: "",
  documentType: "",
  documentNumber: "",
  issueDate: null,
  expiryDate: null,
  issuePlace: "",
  placeOfBirth: "",
  motherFullName: "",
};

export const identityToValues = (
  i: StudentIdentity | null,
): IdentityValues =>
  i
    ? {
        nationality: i.nationality ?? "",
        documentType: i.documentType ?? "",
        documentNumber: i.documentNumber ?? "",
        issueDate: i.issueDate,
        expiryDate: i.expiryDate,
        issuePlace: i.issuePlace ?? "",
        placeOfBirth: i.placeOfBirth ?? "",
        motherFullName: i.motherFullName ?? "",
      }
    : EMPTY_IDENTITY;

const text = (v: string) => v.trim() || null;

export const valuesToIdentity = (
  v: IdentityValues,
): UpdateStudentIdentityInput => ({
  nationality: v.nationality || null,
  documentType: v.documentType || null,
  documentNumber: text(v.documentNumber),
  issueDate: v.issueDate,
  expiryDate: v.expiryDate,
  issuePlace: text(v.issuePlace),
  placeOfBirth: text(v.placeOfBirth),
  motherFullName: text(v.motherFullName),
});

/** True when the user typed anything: an untouched section is not sent. */
export const hasIdentityContent = (v: IdentityValues): boolean =>
  Object.values(valuesToIdentity(v)).some((x) => x !== null);

export type IdentityIssue = { path: keyof IdentityValues; message: string };

/**
 * Blocking problems in the typed identity (the service checks the same):
 * a number needs its type, formats follow the country, expiry after issue.
 */
export function identityIssues(
  v: IdentityValues,
  residenceCountry: CountryCode,
): IdentityIssue[] {
  const out: IdentityIssue[] = [];
  if (v.documentNumber.trim() && !v.documentType) {
    out.push({ path: "documentType", message: "اختر نوع الوثيقة" });
  }
  if (v.documentNumber.trim() && v.documentType) {
    const { errors } = checkDocument({
      documentType: v.documentType,
      documentNumber: v.documentNumber,
      nationality: v.nationality || null,
      residenceCountry,
    });
    for (const message of errors) out.push({ path: "documentNumber", message });
  }
  if (v.issueDate && v.expiryDate && v.expiryDate < v.issueDate) {
    out.push({
      path: "expiryDate",
      message: "تاريخ الانتهاء قبل تاريخ الإصدار",
    });
  }
  return out;
}
