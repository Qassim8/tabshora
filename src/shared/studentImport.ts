/**
 * The data checks of the students import (§5.4, §18.1), row by row and across
 * the file. Pure: the caller (the mock or the server) gathers what is already
 * registered, so both sides accept and refuse the same rows.
 */
import type {
  CountryCode,
  GenderPolicy,
  Id,
  ImportBatchInput,
  ImportIdentity,
  ImportIssue,
  ImportRowResult,
  SectionGender,
} from "./schemas";
import { validation } from "./errors";
import { checkDocument, normalizeDocumentNumber } from "./identity";
import { deriveFullName } from "./names";
import { normalizePhone } from "./phone";
import { capacityState, genderPlacementProblem } from "./placement";
import { normalizeArabic } from "./text";

/** A section of the branch and year the file is imported into (not archived). */
export type ImportSection = {
  id: Id;
  name: string;
  gradeName: string;
  gender: SectionGender;
  capacity: number | null;
};

/** What is already registered, as the checks need it. */
export type ImportLookups = {
  /** null: the branch does not exist. */
  branch: { name: string; genderPolicy: GenderPolicy } | null;
  /** The branch's phone country code and country of residence. */
  dialCode: string;
  residenceCountry: CountryCode;
  sections: readonly ImportSection[];
  /** Active enrollments of the year per section. */
  seats: ReadonlyMap<Id, number>;
  /** A student with this name and birth date. */
  existingStudent(fullName: string, birthDate: string): { fullName: string; studentNumber: string } | undefined;
  /** The guardian holding this normalised phone. */
  guardianByPhone(phone: string): { id: Id; fullName: string } | undefined;
  /** A student already carries this document. */
  documentTaken(identity: ImportIdentity): boolean;
};

const key = (...parts: (string | null)[]) =>
  parts.map((p) => normalizeArabic(p ?? "")).join("|");

export type CheckedImport = {
  results: ImportRowResult[];
  /** Per row: the section it goes to (null when not found). */
  sectionOf: Map<number, Id>;
};

/** All the data checks of the import, row by row and across the file. */
export function checkImportRows(
  data: ImportLookups,
  input: ImportBatchInput,
  options: { identityAllowed: boolean },
): CheckedImport {
  const { branch, dialCode, residenceCountry: residence } = data;
  if (!branch) throw validation("الفرع غير موجود");
  const sections = new Map(data.sections.map((s) => [key(s.gradeName, s.name), s]));
  const seats = new Map(data.seats);

  const studentsInFile = new Map<string, number>();
  const phonesInFile = new Map<string, number>();
  const docsInFile = new Map<string, number>();
  const sectionOf = new Map<number, Id>();

  const results = input.rows.map((row): ImportRowResult => {
    const issues: ImportIssue[] = [];
    const add = (
      level: ImportIssue["level"],
      field: string | null,
      message: string,
    ) => issues.push({ level, field, message });

    /* section: exists, gender rule (error), capacity (warning, as in registration) */
    const section = sections.get(key(row.gradeName, row.sectionName));
    if (!section)
      add(
        "error",
        "sectionName",
        `لا توجد شعبة «${row.gradeName} - ${row.sectionName}» في ${branch.name} لهذا العام`,
      );
    else {
      const problem = genderPlacementProblem(
        row.gender,
        section,
        branch.genderPolicy,
      );
      if (problem) add("error", "sectionName", problem);
      else {
        const count = (seats.get(section.id) ?? 0) + 1;
        seats.set(section.id, count);
        sectionOf.set(row.rowNumber, section.id);
        if (capacityState(section.capacity, count - 1).isFull)
          add(
            "warning",
            "sectionName",
            "الشعبة ممتلئة: راجع السعة أو اختر شعبة أخرى",
          );
      }
    }

    /* the same student twice in the file, or already registered */
    const fullName = deriveFullName(row);
    const studentKey = `${key(fullName)}|${row.birthDate}`;
    const firstRow = studentsInFile.get(studentKey);
    if (firstRow !== undefined)
      add("error", null, `مكرر في الملف: نفس الطالب في الصف ${firstRow}`);
    else studentsInFile.set(studentKey, row.rowNumber);
    const existing = data.existingStudent(fullName, row.birthDate);
    if (existing)
      add(
        "warning",
        null,
        `قد يكون مسجلاً من قبل: ${existing.fullName} (${existing.studentNumber})`,
      );

    /* phones: normalised with the branch's country code */
    if (row.phone && !normalizePhone(row.phone, dialCode))
      add("error", "phone", "هاتف الطالب غير صالح");
    if (row.guardianAltPhone && !normalizePhone(row.guardianAltPhone, dialCode))
      add("error", "guardianAltPhone", "الرقم البديل غير صالح");
    const phone = normalizePhone(row.guardianPhone, dialCode);
    let existingGuardian: ImportRowResult["existingGuardian"] = null;
    let siblingOfRow: number | null = null;
    if (!phone) add("error", "guardianPhone", "هاتف ولي الأمر غير صالح");
    else {
      const g = data.guardianByPhone(phone);
      if (g) {
        existingGuardian = { id: g.id, fullName: g.fullName };
        add("info", "guardianPhone", `يُربط بولي الأمر المسجل: ${g.fullName}`);
      }
      const earlier = phonesInFile.get(phone);
      if (earlier !== undefined) {
        siblingOfRow = earlier;
        if (!g)
          add(
            "info",
            "guardianPhone",
            `أخ/أخت للصف ${earlier}: ولي أمر واحد لهما`,
          );
      } else phonesInFile.set(phone, row.rowNumber);
    }

    /* identity (module on and permitted only) */
    if (row.identity && options.identityAllowed) {
      const id = row.identity;
      const check = checkDocument({
        documentType: id.documentType,
        documentNumber: id.documentNumber,
        nationality: id.nationality,
        residenceCountry: residence,
      });
      for (const e of check.errors) add("error", "documentNumber", e);
      for (const w of check.warnings) add("warning", "documentNumber", w);
      if (id.issueDate && id.expiryDate && id.expiryDate < id.issueDate)
        add("error", "expiryDate", "تاريخ الانتهاء قبل تاريخ الإصدار");
      if (id.documentNumber && id.documentType && check.errors.length === 0) {
        const docKey = `${id.documentType}|${id.nationality ?? ""}|${normalizeDocumentNumber(id.documentNumber)}`;
        const earlier = docsInFile.get(docKey);
        if (earlier !== undefined)
          add(
            "error",
            "documentNumber",
            `رقم الوثيقة مكرر في الملف (الصف ${earlier})`,
          );
        else docsInFile.set(docKey, row.rowNumber);
        if (data.documentTaken(id))
          add("error", "documentNumber", "رقم الوثيقة مسجل لطالب آخر");
      }
    }

    return { rowNumber: row.rowNumber, issues, existingGuardian, siblingOfRow };
  });
  return { results, sectionOf };
}
