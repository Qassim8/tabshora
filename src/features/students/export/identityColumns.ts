import type { ExcelColumn } from "@/lib/excel";
import { countryName } from "@/shared/countries";
import { documentTypeLabels, genderLabels } from "@/shared/labels";
import type { IdentityExportRow } from "@/shared/schemas";

/**
 * Columns of the identity export. Dates stay `YYYY-MM-DD` and numbers are
 * written as text with Latin digits: what government platforms expect, and
 * leading zeros survive.
 */
export const identityExportColumns: readonly ExcelColumn<IdentityExportRow>[] = [
  { header: "رقم الطالب", width: 12, type: "text", value: (r) => r.studentNumber },
  { header: "الاسم الأول", value: (r) => r.firstName },
  { header: "اسم الأب", value: (r) => r.fatherName },
  { header: "اسم الجد", value: (r) => r.grandfatherName },
  { header: "اسم العائلة", value: (r) => r.familyName },
  { header: "الاسم الكامل", width: 28, value: (r) => r.fullName },
  { header: "الجنس", width: 8, value: (r) => genderLabels[r.gender] },
  { header: "تاريخ الميلاد", width: 14, type: "text", value: (r) => r.birthDate },
  { header: "الفرع", value: (r) => r.branchName },
  { header: "الصف", value: (r) => r.gradeName },
  { header: "الشعبة", width: 10, value: (r) => r.sectionName },
  {
    header: "الجنسية",
    value: (r) => (r.nationality ? countryName(r.nationality) : null),
  },
  {
    header: "نوع الوثيقة",
    value: (r) => (r.documentType ? documentTypeLabels[r.documentType] : null),
  },
  { header: "رقم الوثيقة", width: 18, type: "text", value: (r) => r.documentNumber },
  { header: "تاريخ الإصدار", width: 14, type: "text", value: (r) => r.issueDate },
  { header: "تاريخ الانتهاء", width: 14, type: "text", value: (r) => r.expiryDate },
  { header: "مكان الإصدار", value: (r) => r.issuePlace },
  { header: "مكان الميلاد", value: (r) => r.placeOfBirth },
  { header: "اسم الأم", width: 28, value: (r) => r.motherFullName },
  { header: "الصورة", width: 10, value: (r) => (r.hasPhoto ? "موجودة" : "ناقصة") },
];
