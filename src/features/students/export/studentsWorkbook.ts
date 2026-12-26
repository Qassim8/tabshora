/**
 * Lays the full students export out in three sheets: الطلاب (one row per
 * student, a title block on top), أولياء الأمور (one row per relationship)
 * and ملخص (counts). Pure: the data comes from the service already stripped
 * of what the caller may not see.
 */
import { buildSheet, type BuiltSheet, type ExcelColumn } from "@/lib/excel";
import { countryName } from "@/shared/countries";
import { yearsBetween } from "@/shared/dates";
import {
  accountStandingLabels,
  documentTypeLabels,
  genderLabels,
  guardianRelationLabels,
  studentStatusLabels,
} from "@/shared/labels";
import { PAYER_NUMBER_LABEL } from "@/shared/payerNumber";
import type {
  ExportFinance,
  ExportGroup,
  GuardianExportRow,
  StudentExport,
  StudentExportRow,
} from "@/shared/schemas";

type Col = ExcelColumn<StudentExportRow>;

export const exportGroupLabels: Record<ExportGroup, string> = {
  basic: "البيانات الأساسية",
  enrollment: "التسجيل",
  guardians: "ولي الأمر الدافع",
  identity: "الهوية",
  finance: "المالية",
  sensitive: "الصحة والملاحظات الخاصة",
};

const basicColumns = (asOf: string): Col[] => [
  {
    header: "رقم الطالب",
    width: 12,
    type: "text",
    value: (r) => r.studentNumber,
  },
  { header: "الاسم الأول", value: (r) => r.firstName },
  { header: "اسم الأب", value: (r) => r.fatherName },
  { header: "اسم الجد", value: (r) => r.grandfatherName },
  { header: "اسم العائلة", value: (r) => r.familyName },
  { header: "الاسم الكامل", width: 30, value: (r) => r.fullName },
  { header: "الجنس", width: 8, value: (r) => genderLabels[r.gender] },
  {
    header: "تاريخ الميلاد",
    width: 13,
    type: "date",
    value: (r) => r.birthDate,
  },
  {
    header: "العمر",
    width: 7,
    type: "number",
    value: (r) => yearsBetween(r.birthDate, asOf),
  },
  { header: "هاتف الطالب", width: 16, type: "phone", value: (r) => r.phone },
  { header: "الحالة", width: 10, value: (r) => studentStatusLabels[r.status] },
];

const enrollmentColumns: Col[] = [
  { header: "الفرع", value: (r) => r.branchName },
  { header: "المرحلة", value: (r) => r.stageName },
  { header: "الصف", value: (r) => r.gradeName },
  { header: "الشعبة", width: 9, value: (r) => r.sectionName },
  {
    header: "تاريخ التسجيل",
    width: 13,
    type: "date",
    value: (r) => r.enrollmentDate,
  },
];

const guardianColumns: Col[] = [
  { header: "ولي الأمر الدافع", width: 26, value: (r) => r.payerName },
  {
    header: PAYER_NUMBER_LABEL,
    width: 13,
    type: "text",
    value: (r) => r.payerNumber,
  },
  {
    header: "صلة القرابة",
    width: 11,
    value: (r) =>
      r.payerRelation ? guardianRelationLabels[r.payerRelation] : null,
  },
  {
    header: "هاتف ولي الأمر",
    width: 16,
    type: "phone",
    value: (r) => r.payerPhone,
  },
];

const identityColumns: Col[] = [
  {
    header: "الجنسية",
    value: (r) =>
      r.identity?.nationality ? countryName(r.identity.nationality) : null,
  },
  {
    header: "نوع الوثيقة",
    value: (r) =>
      r.identity?.documentType
        ? documentTypeLabels[r.identity.documentType]
        : null,
  },
  {
    header: "رقم الوثيقة",
    width: 18,
    type: "text",
    value: (r) => r.identity?.documentNumber ?? null,
  },
  {
    header: "تاريخ الإصدار",
    width: 13,
    type: "date",
    value: (r) => r.identity?.issueDate ?? null,
  },
  {
    header: "تاريخ الانتهاء",
    width: 13,
    type: "date",
    value: (r) => r.identity?.expiryDate ?? null,
  },
  { header: "مكان الإصدار", value: (r) => r.identity?.issuePlace ?? null },
  { header: "مكان الميلاد", value: (r) => r.identity?.placeOfBirth ?? null },
  {
    header: "اسم الأم",
    width: 26,
    value: (r) => r.identity?.motherFullName ?? null,
  },
];

/** One set of money columns per currency: amounts are never summed across. */
function financeColumns(currencies: StudentExport["currencies"]): Col[] {
  const amount = (
    code: string,
    decimals: number,
    header: string,
    key: keyof ExportFinance,
  ): Col => ({
    header: `${header} (${code})`,
    width: 14,
    type: "money",
    decimals,
    value: (r) => {
      const f = r.finance?.find((x) => x.currency === code);
      return f ? (f[key] as number) : null;
    },
  });
  return [
    ...currencies.flatMap(({ code, decimals }) => [
      amount(code, decimals, "إجمالي الرسوم", "grossMinor"),
      amount(code, decimals, "الخصومات", "discountMinor"),
      amount(code, decimals, "المدفوع", "paidMinor"),
      amount(code, decimals, "المتبقي", "remainingMinor"),
      amount(code, decimals, "متأخر ولي الأمر", "overdueMinor"),
    ]),
    {
      header: "حالة السداد",
      width: 12,
      value: (r) => (r.standing ? accountStandingLabels[r.standing] : null),
    },
  ];
}

const sensitiveColumns: Col[] = [
  {
    header: "الحساسية",
    width: 20,
    value: (r) => r.sensitive?.allergies ?? null,
  },
  {
    header: "أمراض مزمنة",
    width: 20,
    value: (r) => r.sensitive?.chronicConditions ?? null,
  },
  {
    header: "الأدوية",
    width: 20,
    value: (r) => r.sensitive?.medications ?? null,
  },
  {
    header: "قيود الاستلام",
    width: 26,
    value: (r) => r.sensitive?.pickupRestrictions ?? null,
  },
  {
    header: "ملاحظات خاصة",
    width: 26,
    value: (r) => r.sensitive?.otherNotes ?? null,
  },
];

/** The students sheet's columns for the exported groups, in a fixed order. */
export function studentColumns(data: StudentExport): Col[] {
  const asOf = data.meta.generatedLocal.slice(0, 10);
  const has = (g: ExportGroup) => data.groups.includes(g);
  return [
    ...basicColumns(asOf),
    ...(has("enrollment") ? enrollmentColumns : []),
    ...(has("guardians") ? guardianColumns : []),
    ...(has("identity") ? identityColumns : []),
    ...(has("finance") ? financeColumns(data.currencies) : []),
    ...(has("sensitive") ? sensitiveColumns : []),
  ];
}

export function guardianSheetColumns(
  withIdentity: boolean,
): ExcelColumn<GuardianExportRow>[] {
  return [
    {
      header: "رقم الطالب",
      width: 12,
      type: "text",
      value: (r) => r.studentNumber,
    },
    { header: "اسم الطالب", width: 30, value: (r) => r.studentName },
    { header: "ولي الأمر", width: 26, value: (r) => r.guardianName },
    {
      header: "صلة القرابة",
      width: 11,
      value: (r) => guardianRelationLabels[r.relation],
    },
    { header: "الهاتف", width: 16, type: "phone", value: (r) => r.phone },
    { header: "الدافع", width: 8, value: (r) => (r.isPayer ? "نعم" : "لا") },
    ...(withIdentity
      ? ([
          {
            header: "الجنسية",
            value: (r) =>
              r.identity?.nationality
                ? countryName(r.identity.nationality)
                : null,
          },
          {
            header: "نوع الوثيقة",
            value: (r) =>
              r.identity?.documentType
                ? documentTypeLabels[r.identity.documentType]
                : null,
          },
          {
            header: "رقم الوثيقة",
            width: 18,
            type: "text",
            value: (r) => r.identity?.documentNumber ?? null,
          },
        ] satisfies ExcelColumn<GuardianExportRow>[])
      : []),
  ];
}

type SummaryRow = { group: string; label: string; count: number };

/** Counts by branch, grade, status and gender. */
export function summaryRows(
  students: readonly StudentExportRow[],
): SummaryRow[] {
  const count = (group: string, key: (s: StudentExportRow) => string) => {
    const m = new Map<string, number>();
    for (const s of students) m.set(key(s), (m.get(key(s)) ?? 0) + 1);
    return [...m.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], "ar"))
      .map(([label, n]) => ({ group, label, count: n }));
  };
  return [
    { group: "الإجمالي", label: "كل الطلاب", count: students.length },
    ...count("الفرع", (s) => s.branchName ?? "—"),
    ...count("الصف", (s) => s.gradeName ?? "—"),
    ...count("الحالة", (s) => studentStatusLabels[s.status]),
    ...count("الجنس", (s) => genderLabels[s.gender]),
  ];
}

/** Title block: school, branch, year, filters, when and by whom. */
export function titleLines(data: StudentExport, filtersText: string): string[] {
  const { meta } = data;
  return [
    `${meta.schoolName} — سجل الطلاب`,
    `الفرع: ${meta.branchName ?? "كل الفروع"} · العام الدراسي: ${meta.yearName}`,
    `النطاق: ${filtersText}`,
    `تاريخ الاستخراج: ${meta.generatedLocal} · بواسطة: ${meta.userName}`,
  ];
}

export function studentsWorkbook(
  data: StudentExport,
  filtersText: string,
): BuiltSheet[] {
  const sheets: BuiltSheet[] = [
    buildSheet({
      name: "الطلاب",
      title: titleLines(data, filtersText),
      columns: studentColumns(data),
      rows: data.students,
    }),
  ];
  if (data.groups.includes("guardians"))
    sheets.push(
      buildSheet({
        name: "أولياء الأمور",
        columns: guardianSheetColumns(
          data.guardians.some((g) => g.identity !== null),
        ),
        rows: data.guardians,
      }),
    );
  sheets.push(
    buildSheet({
      name: "ملخص",
      columns: [
        { header: "التصنيف", width: 12, value: (r: SummaryRow) => r.group },
        { header: "القيمة", width: 28, value: (r: SummaryRow) => r.label },
        {
          header: "العدد",
          width: 10,
          type: "number",
          value: (r: SummaryRow) => r.count,
        },
      ],
      rows: summaryRows(data.students),
    }),
  );
  return sheets;
}
