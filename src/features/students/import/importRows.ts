/**
 * The browser side of the students import (§5.4): the columns, matching the
 * file's headers to them, turning each row into a checked ImportRowInput
 * (Zod, Arabic messages per field), the template and the error file. Pure,
 * so it is tested without a page.
 */
import {
  buildSheet,
  cellText,
  dateFromCell,
  numberMayBeDamaged,
  type BuiltSheet,
  type CellInput,
  type ReadRow,
} from "@/lib/excel";
import { COUNTRY_OPTIONS } from "@/shared/countries";
import { documentTypeLabels, guardianRelationLabels } from "@/shared/labels";
import {
  DocumentType,
  GuardianRelation,
  ImportRowInput,
  type ImportIssue,
} from "@/shared/schemas";
import { normalizeArabic } from "@/shared/text";

export type ImportFieldKey =
  | Exclude<keyof ImportRowInput, "rowNumber" | "identity">
  | keyof NonNullable<ImportRowInput["identity"]>;

type Kind =
  | "text"
  | "date"
  | "phone"
  | "gender"
  | "relation"
  | "country"
  | "docType"
  | "docNumber";

export type ImportField = {
  key: ImportFieldKey;
  header: string;
  required: boolean;
  kind: Kind;
  identity: boolean;
  /** Other headers that mean the same column. */
  aliases: readonly string[];
  example: string;
  hint: string;
};

const f = (
  key: ImportFieldKey,
  header: string,
  kind: Kind,
  example: string,
  opts: {
    required?: boolean;
    identity?: boolean;
    aliases?: string[];
    hint?: string;
  } = {},
): ImportField => ({
  key,
  header,
  kind,
  example,
  required: opts.required ?? false,
  identity: opts.identity ?? false,
  aliases: opts.aliases ?? [],
  hint: opts.hint ?? "",
});

export const IMPORT_FIELDS: readonly ImportField[] = [
  f("firstName", "الاسم الأول", "text", "سالم", {
    required: true,
    aliases: ["الاسم"],
  }),
  f("fatherName", "اسم الأب", "text", "محمد", {
    required: true,
    aliases: ["الأب"],
  }),
  f("grandfatherName", "اسم الجد", "text", "عبدالله", { aliases: ["الجد"] }),
  f("familyName", "اسم العائلة", "text", "الحربي", {
    required: true,
    aliases: ["العائلة", "اللقب"],
  }),
  f("gender", "الجنس", "gender", "ذكر", {
    required: true,
    hint: "ذكر أو أنثى",
  }),
  f("birthDate", "تاريخ الميلاد", "date", "2016-03-14", {
    required: true,
    aliases: ["الميلاد"],
    hint: "YYYY-MM-DD أو DD/MM/YYYY أو خلية تاريخ",
  }),
  f("phone", "هاتف الطالب", "phone", "", { hint: "اختياري" }),
  f("gradeName", "الصف", "text", "الثالث الابتدائي", {
    required: true,
    hint: "كما هو في النظام",
  }),
  f("sectionName", "الشعبة", "text", "أ", {
    required: true,
    hint: "اسم الشعبة داخل الصف",
  }),
  f("startDate", "تاريخ التسجيل", "date", "", {
    aliases: ["تاريخ التسجيل"],
    hint: "فارغ = اليوم",
  }),
  f("guardianName", "اسم ولي الأمر", "text", "محمد عبدالله الحربي", {
    required: true,
    aliases: ["ولي الأمر"],
  }),
  f("guardianPhone", "هاتف ولي الأمر", "phone", "0501234567", {
    required: true,
    aliases: ["جوال ولي الأمر", "رقم ولي الأمر"],
    hint: "اكتبه نصاً حتى لا يفقد الصفر البادئ",
  }),
  f("guardianRelation", "صلة القرابة", "relation", "الأب", {
    required: true,
    aliases: ["القرابة", "الصلة"],
    hint: "الأب، الأم، الأخ، الأخت، العم/الخال، العمة/الخالة، الجد/الجدة، أخرى",
  }),
  f("guardianAltPhone", "رقم بديل", "phone", "", { aliases: ["هاتف بديل"] }),
  f("notes", "ملاحظات", "text", ""),
  f("nationality", "الجنسية", "country", "السعودية", {
    identity: true,
    hint: "اسم الدولة أو رمزها (SA)",
  }),
  f("documentType", "نوع الوثيقة", "docType", "هوية وطنية", {
    identity: true,
  }),
  f("documentNumber", "رقم الوثيقة", "docNumber", "1012345678", {
    identity: true,
    hint: "نصاً حتى لا يفقد الصفر البادئ",
  }),
  f("issueDate", "تاريخ الإصدار", "date", "", { identity: true }),
  f("expiryDate", "تاريخ الانتهاء", "date", "", { identity: true }),
  f("issuePlace", "مكان الإصدار", "text", "", { identity: true }),
  f("placeOfBirth", "مكان الميلاد", "text", "", { identity: true }),
  f("motherFullName", "اسم الأم", "text", "", { identity: true }),
];

export const importFields = (identity: boolean) =>
  IMPORT_FIELDS.filter((x) => identity || !x.identity);

/** Field key → column index in the file (null = not in the file). */
export type ColumnMapping = Partial<Record<ImportFieldKey, number | null>>;

const norm = (s: string) => normalizeArabic(s).replace(/[\s_\-*:]/g, "");

/** Matches the file's headers to the fields by name (and known aliases). */
export function autoMap(
  headers: readonly string[],
  fields: readonly ImportField[] = IMPORT_FIELDS,
): ColumnMapping {
  const taken = new Set<number>();
  const out: ColumnMapping = {};
  for (const field of fields) {
    const names = [field.header, ...field.aliases].map(norm);
    const i = headers.findIndex(
      (h, idx) => !taken.has(idx) && names.includes(norm(h)),
    );
    out[field.key] = i >= 0 ? i : null;
    if (i >= 0) taken.add(i);
  }
  return out;
}

/** Identity headers present in a file the user may not (or need not) import. */
export const identityColumnsInFile = (headers: readonly string[]): string[] => {
  const mapped = autoMap(
    headers,
    IMPORT_FIELDS.filter((x) => x.identity),
  );
  return Object.values(mapped)
    .filter((i): i is number => i !== null && i !== undefined)
    .map((i) => headers[i] ?? "");
};

/* ---------- values ---------- */

const lookup = <T extends string>(
  labels: Record<T, string>,
  extra: Record<string, T> = {},
) => {
  const m = new Map<string, T>();
  for (const [value, label] of Object.entries(labels) as [T, string][]) {
    m.set(norm(value), value);
    for (const part of label.split("/")) m.set(norm(part), value);
    m.set(norm(label), value);
  }
  for (const [k, v] of Object.entries(extra)) m.set(norm(k), v);
  return (s: string): T | null => m.get(norm(s)) ?? null;
};

const genderOf = lookup(
  { male: "ذكر", female: "أنثى" },
  { m: "male", f: "female", ولد: "male", بنت: "female", انثي: "female" },
);
const relationOf = lookup(guardianRelationLabels, {
  اب: "father",
  ام: "mother",
  اخ: "brother",
  اخت: "sister",
  عم: "uncle",
  خال: "uncle",
  عمه: "aunt",
  خاله: "aunt",
  جد: "grandparent",
  جده: "grandparent",
});
const docTypeOf = lookup(documentTypeLabels, {
  "الهوية الوطنية": "national_id",
  هوية: "national_id",
  الاقامة: "residence_permit",
  جواز: "passport",
  "جواز السفر": "passport",
});
/**
 * A country by code (SA), full Arabic name, or a word of the name that only
 * one country has ("السعودية" for "المملكة العربية السعودية").
 */
const countryOf = (() => {
  const m = new Map<string, string>();
  const words = new Map<string, string | null>();
  for (const o of COUNTRY_OPTIONS) {
    m.set(norm(o.value), o.value);
    m.set(norm(o.label), o.value);
    for (const w of normalizeArabic(o.label).split(" "))
      if (w.length >= 3) words.set(w, words.has(w) ? null : o.value);
  }
  return (s: string) =>
    m.get(norm(s)) ??
    words.get(normalizeArabic(s)) ??
    (/^[A-Za-z]{2}$/.test(s.trim()) ? s.trim().toUpperCase() : null);
})();

export type ParsedRow = {
  rowNumber: number;
  /** null when the row failed the browser's checks. */
  input: ImportRowInput | null;
  issues: ImportIssue[];
  /** The cells as text, for the preview and the error file. */
  raw: string[];
};

/**
 * One file row → a checked ImportRowInput, or errors per field. Phones and
 * document numbers that came as numbers are kept but flagged.
 */
export function parseRow(
  row: ReadRow,
  mapping: ColumnMapping,
  options: { identity: boolean },
): ParsedRow {
  const issues: ImportIssue[] = [];
  const cell = (k: ImportFieldKey): CellInput => {
    const i = mapping[k];
    return i === null || i === undefined ? null : (row.cells[i] ?? null);
  };
  const textOf = (k: ImportFieldKey) => {
    const t = cellText(cell(k));
    return t === "" ? null : t;
  };
  const dateOf = (k: ImportFieldKey, label: string) => {
    const v = cell(k);
    if (v === null || v === "") return null;
    const d = dateFromCell(v);
    if (!d)
      issues.push({
        level: "error",
        field: k,
        message: `${label}: تاريخ غير مفهوم «${cellText(v)}»`,
      });
    return d;
  };
  const damaged = (k: ImportFieldKey, label: string) => {
    if (numberMayBeDamaged(cell(k)))
      issues.push({
        level: "warning",
        field: k,
        message: `${label}: قد يكون الرقم فقد صفره البادئ — راجعه`,
      });
  };
  const choice = <T>(
    k: ImportFieldKey,
    label: string,
    of: (s: string) => T | null,
  ) => {
    const t = textOf(k);
    if (t === null) return null;
    const v = of(t);
    if (v === null)
      issues.push({
        level: "error",
        field: k,
        message: `${label}: قيمة غير معروفة «${t}»`,
      });
    return v;
  };

  damaged("phone", "هاتف الطالب");
  damaged("guardianPhone", "هاتف ولي الأمر");
  damaged("guardianAltPhone", "الرقم البديل");

  const identity = options.identity
    ? {
        nationality: choice("nationality", "الجنسية", countryOf),
        documentType: choice(
          "documentType",
          "نوع الوثيقة",
          (s) => docTypeOf(s) ?? DocumentType.safeParse(s).data ?? null,
        ),
        documentNumber: textOf("documentNumber"),
        issueDate: dateOf("issueDate", "تاريخ الإصدار"),
        expiryDate: dateOf("expiryDate", "تاريخ الانتهاء"),
        issuePlace: textOf("issuePlace"),
        placeOfBirth: textOf("placeOfBirth"),
        motherFullName: textOf("motherFullName"),
      }
    : null;
  if (options.identity) damaged("documentNumber", "رقم الوثيقة");

  const candidate = {
    rowNumber: row.number,
    firstName: textOf("firstName") ?? "",
    fatherName: textOf("fatherName") ?? "",
    grandfatherName: textOf("grandfatherName"),
    familyName: textOf("familyName") ?? "",
    gender: choice("gender", "الجنس", genderOf),
    birthDate: dateOf("birthDate", "تاريخ الميلاد"),
    phone: textOf("phone"),
    notes: textOf("notes"),
    gradeName: textOf("gradeName") ?? "",
    sectionName: textOf("sectionName") ?? "",
    startDate: dateOf("startDate", "تاريخ التسجيل"),
    guardianName: textOf("guardianName") ?? "",
    guardianPhone: textOf("guardianPhone") ?? "",
    guardianRelation: choice(
      "guardianRelation",
      "صلة القرابة",
      (s) => relationOf(s) ?? GuardianRelation.safeParse(s).data ?? null,
    ),
    guardianAltPhone: textOf("guardianAltPhone"),
    identity:
      identity && Object.values(identity).some((v) => v !== null)
        ? identity
        : null,
  };
  if (candidate.gender === null && textOf("gender") === null)
    issues.push({ level: "error", field: "gender", message: "الجنس مطلوب" });
  if (candidate.birthDate === null && cell("birthDate") === null)
    issues.push({
      level: "error",
      field: "birthDate",
      message: "تاريخ الميلاد مطلوب",
    });
  if (
    candidate.guardianRelation === null &&
    textOf("guardianRelation") === null
  )
    issues.push({
      level: "error",
      field: "guardianRelation",
      message: "صلة القرابة مطلوبة",
    });

  const parsed = ImportRowInput.safeParse(candidate);
  if (!parsed.success)
    for (const issue of parsed.error.issues) {
      const field = String(issue.path.at(-1) ?? "");
      // Fields already reported above (unknown value) are not repeated.
      if (issues.some((x) => x.field === field && x.level === "error"))
        continue;
      if (["gender", "birthDate", "guardianRelation"].includes(field)) continue;
      issues.push({ level: "error", field, message: issue.message });
    }
  const hasError = issues.some((x) => x.level === "error");
  return {
    rowNumber: row.number,
    input: !hasError && parsed.success ? parsed.data : null,
    issues,
    raw: row.cells.map(cellText),
  };
}

/** The header row is the first row; the rest are students. */
export function splitHeader(rows: readonly ReadRow[]): {
  headers: string[];
  body: ReadRow[];
} {
  const [first, ...body] = rows;
  return { headers: (first?.cells ?? []).map(cellText), body };
}

/* ---------- files ---------- */

/** The template: the columns, an example row, and an instructions sheet. */
export function templateWorkbook(identity: boolean): BuiltSheet[] {
  const fields = importFields(identity);
  type Ex = Record<string, string>;
  const example: Ex = Object.fromEntries(fields.map((x) => [x.key, x.example]));
  return [
    buildSheet({
      name: "الطلاب",
      columns: fields.map((x) => ({
        header: x.header,
        width: Math.max(12, x.header.length + 4),
        // Every column is text: phones and numbers keep their zeros.
        type: "text" as const,
        value: (r: Ex) => r[x.key] ?? null,
      })),
      rows: [example],
    }),
    buildSheet({
      name: "تعليمات",
      columns: [
        { header: "العمود", width: 18, value: (r: ImportField) => r.header },
        {
          header: "إلزامي",
          width: 8,
          value: (r: ImportField) => (r.required ? "نعم" : "لا"),
        },
        {
          header: "مثال",
          width: 22,
          type: "text",
          value: (r: ImportField) => r.example,
        },
        { header: "ملاحظات", width: 50, value: (r: ImportField) => r.hint },
      ],
      rows: fields,
      title: [
        "استيراد الطلاب: صف لكل طالب، والصف الأول عناوين الأعمدة.",
        "احذف صف المثال قبل الرفع. الحد الأقصى 2000 صف. الإخوة: نفس هاتف ولي الأمر = ولي أمر واحد.",
      ],
    }),
  ];
}

/** Rows that were not imported, with the reasons, ready to fix and re-upload. */
export function errorWorkbook(
  headers: readonly string[],
  rows: readonly { rowNumber: number; raw: string[]; issues: ImportIssue[] }[],
): BuiltSheet[] {
  type Row = (typeof rows)[number];
  return [
    buildSheet({
      name: "أخطاء الاستيراد",
      columns: [
        {
          header: "رقم الصف في الملف",
          width: 10,
          type: "number",
          value: (r: Row) => r.rowNumber,
        },
        {
          header: "الأخطاء",
          width: 50,
          value: (r: Row) =>
            r.issues
              .filter((i) => i.level === "error")
              .map((i) => i.message)
              .join("؛ "),
        },
        ...headers.map((h, i) => ({
          header: h || `عمود ${i + 1}`,
          width: 16,
          type: "text" as const,
          value: (r: Row) => r.raw[i] ?? null,
        })),
      ],
      rows,
    }),
  ];
}
