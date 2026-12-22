/**
 * Students import (§5.4, §18.1): the checks that need the data, and the
 * batch itself. Preview and batch run the same checks, so a row that was
 * valid in the preview cannot slip through changed.
 */
import {
  ImportBatchInput,
  type CountryCode,
  type Id,
  type ImportResult,
  type ImportRowResult,
  type RegisterGuardianInput,
} from "@/shared/schemas";
import { conflict, validation } from "@/shared/errors";
import { normalizePhone } from "@/shared/phone";
import { checkImportRows, type ImportLookups } from "@/shared/studentImport";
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

/** What the shared checks need, read from the mock's tables. */
function lookupsOf(db: MockDb, input: ImportBatchInput): ImportLookups {
  const { branchId, academicYearId } = input;
  const branch = db.branches.find((b) => b.id === branchId);
  const grades = new Map(db.grades.map((g) => [g.id, g]));
  const seats = new Map<Id, number>();
  for (const e of db.enrollments)
    if (e.status === "active" && e.academicYearId === academicYearId)
      seats.set(e.sectionId, (seats.get(e.sectionId) ?? 0) + 1);
  return {
    branch: branch ?? null,
    dialCode: branch ? countryCodeFor(db, branchId) : "",
    residenceCountry: countryFor(db, branchId) as CountryCode,
    sections: db.sections
      .filter((s) => s.branchId === branchId && s.academicYearId === academicYearId && s.archivedAt === null)
      .map((s) => ({ ...s, gradeName: grades.get(s.gradeId)?.name ?? "" })),
    seats,
    existingStudent: (fullName, birthDate) => findDuplicateStudents(db, { fullName, birthDate })[0],
    guardianByPhone: (phone) => guardiansWithPhone(db, phone)[0],
    documentTaken: (identity) => findDocumentDuplicates(db, identity).length > 0,
  };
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
  const input = parse(raw);
  return checkImportRows(lookupsOf(db, input), input, options).results;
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
  const { results, sectionOf } = checkImportRows(lookupsOf(db, input), input, options);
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
