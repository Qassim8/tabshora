/**
 * Students import (§5.4, §18.1): the checks that need the data, and the
 * batch itself. Preview and batch run the same checks, so a row that was
 * valid in the preview cannot slip through changed.
 */
import {
  ImportBatchInput,
  type CountryCode,
  type Id,
  type ImportIssue,
  type ImportResult,
  type ImportRowResult,
  type RegisterGuardianInput,
} from "@/shared/schemas";
import { conflict, validation } from "@/shared/errors";
import { checkDocument, normalizeDocumentNumber } from "@/shared/identity";
import { deriveFullName } from "@/shared/names";
import { normalizePhone } from "@/shared/phone";
import { capacityState, genderPlacementProblem } from "@/shared/placement";
import { normalizeArabic } from "@/shared/text";
import { faultPoint } from "../faults";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";
import { findDocumentDuplicates } from "./identity";
import {
  countryCodeFor,
  countryFor,
  findDuplicateStudents,
  guardiansWithPhone,
  registerStudent,
} from "./students";

const key = (...parts: (string | null)[]) =>
  parts.map((p) => normalizeArabic(p ?? "")).join("|");

type Checked = {
  results: ImportRowResult[];
  /** Per row: the section it goes to (null when not found). */
  sectionOf: Map<number, Id>;
};

/** All the data checks of the import, row by row and across the file. */
export function checkImportRows(
  db: MockDb,
  input: ImportBatchInput,
  options: { identityAllowed: boolean },
): Checked {
  const { branchId, academicYearId } = input;
  const branch = db.branches.find((b) => b.id === branchId);
  if (!branch) throw validation("الفرع غير موجود");
  const dialCode = countryCodeFor(db, branchId);
  const residence = countryFor(db, branchId) as CountryCode;

  const grades = new Map(db.grades.map((g) => [g.id, g]));
  const sections = new Map<string, (typeof db.sections)[number]>();
  for (const s of db.sections)
    if (
      s.branchId === branchId &&
      s.academicYearId === academicYearId &&
      s.archivedAt === null
    )
      sections.set(key(grades.get(s.gradeId)?.name ?? "", s.name), s);
  const seats = new Map<Id, number>();
  for (const e of db.enrollments)
    if (e.status === "active" && e.academicYearId === academicYearId)
      seats.set(e.sectionId, (seats.get(e.sectionId) ?? 0) + 1);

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
    const existing = findDuplicateStudents(db, {
      fullName,
      birthDate: row.birthDate,
    })[0];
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
      const g = guardiansWithPhone(db, phone)[0];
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
        if (findDocumentDuplicates(db, id).length > 0)
          add("error", "documentNumber", "رقم الوثيقة مسجل لطالب آخر");
      }
    }

    return { rowNumber: row.rowNumber, issues, existingGuardian, siblingOfRow };
  });
  return { results, sectionOf };
}

const parse = (raw: ImportBatchInput) => {
  const parsed = ImportBatchInput.safeParse(raw);
  if (!parsed.success)
    throw validation(
      parsed.error.issues[0]?.message ?? "بيانات الاستيراد غير صالحة",
      parsed.error.issues,
    );
  return parsed.data;
};

export function previewImport(
  db: MockDb,
  raw: ImportBatchInput,
  options: { identityAllowed: boolean },
): ImportRowResult[] {
  return checkImportRows(db, parse(raw), options).results;
}

/**
 * Imports the rows (all valid, or nothing): run inside the kernel's
 * transaction. Fee plans are not applied (fees module's job), and one audit
 * entry records the batch.
 */
export function importStudents(
  ctx: OpContext,
  raw: ImportBatchInput,
  options: { identityAllowed: boolean },
): ImportResult {
  const input = parse(raw);
  const { db } = ctx;
  const { results, sectionOf } = checkImportRows(db, input, options);
  const bad = results.filter((r) => r.issues.some((i) => i.level === "error"));
  if (bad.length > 0)
    throw conflict(
      `يوجد ${bad.length} صف بها أخطاء (أولها الصف ${bad[0]?.rowNumber}). أعد المعاينة.`,
    );

  const guardiansBefore = new Set(db.guardians.map((g) => g.id));
  const ids: Id[] = [];
  let linkedToExisting = 0;
  const half = Math.floor(input.rows.length / 2);
  input.rows.forEach((row, i) => {
    if (i === half) faultPoint("import.midway");
    const sectionId = sectionOf.get(row.rowNumber);
    if (!sectionId) throw validation(`الصف ${row.rowNumber}: الشعبة غير محددة`);
    const phone = normalizePhone(
      row.guardianPhone,
      countryCodeFor(db, input.branchId),
    );
    // Looked up now: a sibling's guardian created earlier in this batch counts.
    const existing = phone ? guardiansWithPhone(db, phone)[0] : undefined;
    if (existing && guardiansBefore.has(existing.id)) linkedToExisting += 1;
    const guardian: RegisterGuardianInput = {
      guardian: existing
        ? { mode: "existing", guardianId: existing.id }
        : {
            mode: "new",
            data: {
              fullName: row.guardianName,
              phone: row.guardianPhone,
              altPhone: row.guardianAltPhone,
              email: null,
              address: null,
              preferredContact: "whatsapp",
            },
            confirmDuplicatePhone: false,
          },
      relation: row.guardianRelation,
      isPayer: true,
      isPrimaryContact: true,
    };
    const student = registerStudent(
      ctx,
      {
        student: {
          firstName: row.firstName,
          fatherName: row.fatherName,
          grandfatherName: row.grandfatherName,
          familyName: row.familyName,
          gender: row.gender,
          birthDate: row.birthDate,
          phone: row.phone,
          photoAttachmentId: null,
          notes: row.notes,
        },
        guardians: [guardian],
        placement: {
          academicYearId: input.academicYearId,
          sectionId,
          startDate: row.startDate ?? ctx.today,
        },
        identity: options.identityAllowed ? row.identity : null,
        // The preview showed possible duplicates; importing confirms them.
        confirmDuplicateStudent: true,
      },
      {
        canWriteSensitive: false,
        canWriteIdentity: options.identityAllowed,
        applyFees: false,
        audit: false,
      },
    );
    ids.push(student.id);
  });

  const guardiansCreated = db.guardians.filter(
    (g) => !guardiansBefore.has(g.id),
  ).length;
  writeAudit(ctx, {
    action: "student.import",
    entityType: "student",
    entityId: ctx.actorId,
    branchId: input.branchId,
    after: {
      count: ids.length,
      guardiansCreated,
      linkedToExisting,
      academicYearId: input.academicYearId,
      studentIds: ids,
    },
  });
  return {
    created: ids.length,
    guardiansCreated,
    linkedToExisting,
    studentIds: ids,
  };
}
