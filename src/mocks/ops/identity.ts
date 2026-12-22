import {
  UpdateStudentIdentityInput,
  type DocumentType,
  type CountryCode,
  type Id,
  type IsoDate,
  type StudentIdentity,
} from "@/shared/schemas";
import {
  checkDocument,
  normalizeDocumentNumber,
} from "@/shared/identity";
import { notFound, validation } from "@/shared/errors";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";
import { countryFor } from "./students";
import { activeEnrollment, latestEnrollment } from "./queries";
import { identityReportRow, type IdentityRow } from "@/shared/identityReport";

const FIELDS = [
  "nationality",
  "documentType",
  "documentNumber",
  "issueDate",
  "expiryDate",
  "issuePlace",
  "placeOfBirth",
  "motherFullName",
] as const;

/**
 * Parses and checks identity input: wrong formats are rejected here (the
 * errors), odd ones only warn in the UI. The number is stored normalised.
 */
export function cleanIdentityInput(
  db: MockDb,
  branchId: Id | null,
  raw: UpdateStudentIdentityInput,
): UpdateStudentIdentityInput {
  const parsed = UpdateStudentIdentityInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات الهوية غير صالحة", parsed.error.issues);
  const check = checkDocument({
    documentType: parsed.data.documentType,
    documentNumber: parsed.data.documentNumber,
    nationality: parsed.data.nationality,
    residenceCountry: countryFor(db, branchId) as CountryCode,
  });
  if (check.errors.length > 0) throw validation(check.errors.join("، "));
  return {
    ...parsed.data,
    documentNumber:
      parsed.data.documentNumber === null
        ? null
        : normalizeDocumentNumber(parsed.data.documentNumber),
  };
}

/** Other students holding the same document (type + number + nationality). */
export function findDocumentDuplicates(
  db: MockDb,
  doc: {
    nationality: CountryCode | null;
    documentType: DocumentType | null;
    documentNumber: string | null;
  },
  excludeStudentId?: Id,
): StudentIdentity[] {
  if (!doc.documentNumber || !doc.documentType) return [];
  const number = normalizeDocumentNumber(doc.documentNumber);
  return db.studentIdentity.filter(
    (r) =>
      r.studentId !== excludeStudentId &&
      r.documentType === doc.documentType &&
      r.nationality === doc.nationality &&
      r.documentNumber !== null &&
      normalizeDocumentNumber(r.documentNumber) === number,
  );
}

/** Creates or updates the row. The audit entry lists field names only. */
export function updateStudentIdentity(
  ctx: OpContext,
  studentId: Id,
  raw: UpdateStudentIdentityInput,
): StudentIdentity {
  if (!ctx.db.students.some((s) => s.id === studentId))
    throw notFound("الطالب");
  const branchId = activeEnrollment(ctx.db, studentId)?.branchId ?? null;
  const values = cleanIdentityInput(ctx.db, branchId, raw);
  let row = ctx.db.studentIdentity.find((r) => r.studentId === studentId);
  const changed = FIELDS.filter((k) => (row?.[k] ?? null) !== values[k]);
  if (row) {
    Object.assign(row, values, { updatedAt: ctx.now });
  } else {
    row = {
      ...values,
      id: ctx.newId(),
      studentId,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      createdBy: ctx.actorId,
    };
    ctx.db.studentIdentity.push(row);
  }
  if (changed.length > 0) {
    writeAudit(ctx, {
      action: "student.identity.update",
      entityType: "student",
      entityId: studentId,
      branchId,
      after: { changedFields: changed },
    });
  }
  return row;
}

/**
 * Checks a guardian's document the same way as a student's (the type decides
 * the format) and returns the number normalised. Keys not sent stay absent.
 */
export function cleanGuardianIdentity<
  T extends {
    nationality?: CountryCode | null;
    documentType?: DocumentType | null;
    documentNumber?: string | null;
  },
>(db: MockDb, branchId: Id | null, data: T, current?: T): T {
  const merged = { ...current, ...data };
  const check = checkDocument({
    documentType: merged.documentType ?? null,
    documentNumber: merged.documentNumber ?? null,
    nationality: merged.nationality ?? null,
    residenceCountry: countryFor(db, branchId) as CountryCode,
  });
  if (check.errors.length > 0) throw validation(check.errors.join("، "));
  if (typeof data.documentNumber === "string")
    return { ...data, documentNumber: normalizeDocumentNumber(data.documentNumber) };
  return data;
}

/* ---------- completeness report ---------- */

/**
 * One row per student actively enrolled in the year (the date of the
 * student's own branch judges the expiry). No filtering by the caller here.
 */
export function identityReportRows(
  db: MockDb,
  academicYearId: Id,
  asOf: (branchId: Id) => IsoDate,
): IdentityRow[] {
  const rows: IdentityRow[] = [];
  for (const st of db.students) {
    const enr = latestEnrollment(db, st.id, academicYearId);
    if (!enr || enr.status !== "active" || st.status !== "active") continue;
    const section = db.sections.find((s) => s.id === enr.sectionId);
    const grade = db.grades.find((g) => g.id === section?.gradeId);
    rows.push(
      identityReportRow(
        {
          studentId: st.id,
          studentNumber: st.studentNumber,
          fullName: st.fullName,
          photoAttachmentId: st.photoAttachmentId,
          branchId: enr.branchId,
          sectionId: enr.sectionId,
          sectionName: section?.name ?? null,
          gradeName: grade?.name ?? null,
          gradeOrder: grade?.order ?? 0,
          identity: db.studentIdentity.find((r) => r.studentId === st.id) ?? null,
        },
        asOf(enr.branchId),
      ),
    );
  }
  return rows;
}
