/**
 * The identity completeness report and its export (§13.3; 02-api §7.4):
 * `student_identity:view` / `export`, only students in the caller's scope.
 * The export is audited with the count and the filters, never the values.
 */
import { sql } from "kysely";
import {
  buildIdentityReport,
  byGradeThenName,
  identityReportRow,
  passesIdentityFilters,
  type IdentityFilters,
  type IdentityRow,
  type IdentitySort,
} from "@/shared/identityReport";
import {
  ListParams,
  type Gender,
  type Id,
  type IdentityExportRow,
  type IdentityReport,
  type StudentIdentity,
} from "@/shared/schemas";
import { inTransaction } from "../../db/transaction";
import { listAccess, requireModule, scopeCondition } from "../access";
import { writeAudit } from "../audit";
import { day, type Ctx } from "../setup/common";
import { identityOf, todayFor } from "./common";

export type IdentityScopeParams = IdentityFilters & {
  academicYearId: Id;
  branchId?: Id | undefined;
  stageId?: Id | undefined;
  gradeId?: Id | undefined;
  sectionId?: Id | undefined;
};

export type IdentityReportQuery = IdentityScopeParams & {
  search?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
  sortBy?: IdentitySort | undefined;
  sortDir?: "asc" | "desc" | undefined;
};

type Person = {
  studentId: Id;
  firstName: string;
  fatherName: string;
  grandfatherName: string | null;
  familyName: string;
  gender: Gender;
  birthDate: string;
  branchName: string | null;
  identity: StudentIdentity | null;
};

/** The actively enrolled students of the year, inside the scope and the chosen place. */
async function scopedStudents(
  ctx: Ctx,
  action: "view" | "export",
  p: IdentityScopeParams,
): Promise<{ rows: IdentityRow[]; people: Map<Id, Person> }> {
  requireModule(ctx.modules, "identity");
  const f = listAccess(ctx.actor, action, "student_identity");
  const db = ctx.db;
  const where = [scopeCondition(f, { branch: "e.branch_id", section: "e.section_id" })];
  if (p.branchId) where.push(sql<boolean>`e.branch_id = ${p.branchId}`);
  if (p.sectionId) where.push(sql<boolean>`e.section_id = ${p.sectionId}`);
  if (p.gradeId) where.push(sql<boolean>`sec.grade_id = ${p.gradeId}`);
  if (p.stageId) where.push(sql<boolean>`gr.stage_id = ${p.stageId}`);

  const found = await sql<{
    studentId: Id;
    studentNumber: string;
    fullName: string;
    firstName: string;
    fatherName: string;
    grandfatherName: string | null;
    familyName: string;
    gender: Gender;
    birthDate: string;
    photoAttachmentId: Id | null;
    branchId: Id;
    branchName: string;
    sectionId: Id;
    sectionName: string;
    gradeName: string;
    gradeOrder: number;
  }>`
    select s.id as "studentId", s.student_number as "studentNumber", s.full_name as "fullName",
      s.first_name as "firstName", s.father_name as "fatherName", s.grandfather_name as "grandfatherName",
      s.family_name as "familyName", s.gender, s.birth_date::text as "birthDate",
      s.photo_attachment_id as "photoAttachmentId", e.branch_id as "branchId", b.name as "branchName",
      e.section_id as "sectionId", sec.name as "sectionName", gr.name as "gradeName", gr."order" as "gradeOrder"
    from students s
    join lateral (select * from enrollments e0 where e0.student_id = s.id and e0.academic_year_id = ${p.academicYearId}
                  order by e0.start_date desc, e0.created_at asc, e0.id limit 1) e on true
    join sections sec on sec.id = e.section_id
    join grades gr on gr.id = sec.grade_id
    join branches b on b.id = e.branch_id
    where e.status = 'active' and s.status = 'active' and ${sql.join(where, sql` and `)}
    order by s.student_number, s.id`.execute(db);

  const ids = found.rows.map((r) => r.studentId);
  const identities = new Map(
    ids.length
      ? (await db.selectFrom("studentIdentity").selectAll().where("studentId", "in", ids).execute()).map(
          (r) => [r.studentId, identityOf(r)] as const,
        )
      : [],
  );

  const todays = new Map<Id, string>();
  const people = new Map<Id, Person>();
  const rows: IdentityRow[] = [];
  for (const r of found.rows) {
    let asOf = todays.get(r.branchId);
    if (!asOf) todays.set(r.branchId, (asOf = await todayFor(db, ctx.now, r.branchId)));
    const identity = identities.get(r.studentId) ?? null;
    rows.push(identityReportRow({ ...r, gradeOrder: Number(r.gradeOrder), identity }, asOf));
    people.set(r.studentId, { ...r, birthDate: day(r.birthDate), identity });
  }
  return { rows, people };
}

export async function identityReport(ctx: Ctx, params: IdentityReportQuery): Promise<IdentityReport> {
  const { rows } = await scopedStudents(ctx, "view", params);
  const page = ListParams.parse(params);
  return buildIdentityReport(rows, {
    ...params,
    page: page.page,
    pageSize: page.pageSize,
    sortBy: params.sortBy ?? "grade",
    sortDir: page.sortDir,
  });
}

export async function exportIdentity(ctx: Ctx, params: IdentityScopeParams): Promise<IdentityExportRow[]> {
  const { rows, people } = await scopedStudents(ctx, "export", params);
  const out = rows
    .filter((r) => passesIdentityFilters(r, params))
    .sort(byGradeThenName)
    .flatMap((r): IdentityExportRow[] => {
      const s = people.get(r.studentId);
      if (!s) return [];
      const id = s.identity;
      return [
        {
          studentNumber: r.studentNumber,
          firstName: s.firstName,
          fatherName: s.fatherName,
          grandfatherName: s.grandfatherName,
          familyName: s.familyName,
          fullName: r.fullName,
          gender: s.gender,
          birthDate: s.birthDate,
          branchName: s.branchName,
          gradeName: r.gradeName,
          sectionName: r.sectionName,
          nationality: id?.nationality ?? null,
          documentType: id?.documentType ?? null,
          documentNumber: id?.documentNumber ?? null,
          issueDate: id?.issueDate ?? null,
          expiryDate: id?.expiryDate ?? null,
          issuePlace: id?.issuePlace ?? null,
          placeOfBirth: id?.placeOfBirth ?? null,
          motherFullName: id?.motherFullName ?? null,
          hasPhoto: r.photoAttachmentId !== null,
        },
      ];
    });
  // Who exported what, when and how much: the values are never logged.
  await inTransaction(ctx.db, (tx) =>
    writeAudit(tx, {
      actorId: ctx.actor.userId,
      action: "student.identity.export",
      entityType: "student_identity",
      entityId: params.academicYearId,
      branchId: params.branchId ?? null,
      after: {
        count: out.length,
        filters: {
          stageId: params.stageId ?? null,
          gradeId: params.gradeId ?? null,
          sectionId: params.sectionId ?? null,
          missing: params.missing ?? null,
          alerts: params.alerts ?? null,
        },
      },
      requestId: ctx.requestId,
    }),
  );
  return out;
}
