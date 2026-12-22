/**
 * Reading students and guardians (docs/server/02-api.md §7.4): lists with
 * search, filters and paging, one student or guardian with the children the
 * caller may see, and the checks the registration form makes before saving.
 * Every read is bounded by the caller's scope, and the sensitive and identity
 * data come only from their own calls (DEC-012, DEC-015).
 */
import { sql, type Expression, type RawBuilder, type SqlBool } from "kysely";
import { notFound } from "@/shared/errors";
import { normalizeDocumentNumber } from "@/shared/identity";
import { accessFilter, can, type AccessFilter } from "@/shared/permissions";
import { looksLikePhone, normalizePhone, phoneSearchDigits } from "@/shared/phone";
import { normalizeArabic } from "@/shared/text";
import type {
  ChildRef,
  DuplicateStudentCheck,
  Gender,
  Guardian,
  GuardianDetail,
  GuardianListItem,
  GuardianLookup,
  GuardianPhoneCheck,
  Id,
  Paginated,
  StudentDetail,
  StudentIdentity,
  StudentListItem,
  StudentSensitive,
  StudentStatus,
} from "@/shared/schemas";
import type { Db, Tx } from "../../db";
import { listAccess, requirePermission, requireModule, scopeCondition } from "../access";
import { standingsOf, summariesOf, loadFamilies } from "../fees/families";
import { readPage, type PageSpec } from "../paging";
import { day, type Ctx } from "../setup/common";
import {
  countryCodeFor,
  enrollmentOf,
  guardianOf,
  guardianReachable,
  identityOf,
  linkOf,
  placementOf,
  sensitiveOf,
  shapeGuardian,
  shapeGuardians,
  studentOf,
  studentVisible,
  todayFor,
} from "./common";

type Q = Db | Tx;

/* ---------- search ---------- */

/** Every word of the query inside the (folded) text, in any order. */
const wordsIn = (query: string, haystack: Expression<string | null>): Expression<SqlBool> => {
  const words = normalizeArabic(query).split(" ").filter(Boolean);
  if (words.length === 0) return sql<SqlBool>`true`;
  return sql<SqlBool>`(${sql.join(
    words.map((w) => sql<SqlBool>`position(${w} in arabic_norm(coalesce(${haystack}, ''))) > 0`),
    sql` and `,
  )})`;
};

/** A phone search ("0501…") matches a stored E.164 number that holds the digits. */
const phoneHas = (query: string, column: string): Expression<SqlBool> => {
  const digits = phoneSearchDigits(query);
  if (!looksLikePhone(query) || digits.length < 3) return sql<SqlBool>`false`;
  return sql<SqlBool>`position(${digits} in regexp_replace(${sql.ref(column)}, '\\D', '', 'g')) > 0`;
};

/* ---------- students ---------- */

export type StudentListParams = {
  academicYearId: Id;
  branchId?: Id | null | undefined;
  sectionId?: Id | undefined;
  gradeId?: Id | undefined;
  stageId?: Id | undefined;
  gender?: Gender | undefined;
  status?: StudentStatus | undefined;
  standing?: string | undefined;
  search?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
  sortBy?: string | undefined;
  sortDir?: "asc" | "desc" | undefined;
};

const STUDENT_PAGE: PageSpec = {
  sorts: {
    fullName: "s.full_name",
    studentNumber: "s.student_number",
    grade: "gr.name",
    attendanceRate: "s.student_number",
  },
  defaultSort: "fullName",
  idColumn: "s.id",
};

type ListRow = {
  id: Id;
  studentNumber: string;
  fullName: string;
  photoAttachmentId: Id | null;
  gender: Gender;
  birthDate: string;
  status: StudentStatus;
  enrollmentId: Id;
  branchId: Id;
  sectionId: Id;
  sectionName: string;
  gradeName: string;
  guardianName: string | null;
  guardianPhone: string | null;
  familyAccountId: Id | null;
};

/**
 * One row per student enrolled in the year (their latest placement that
 * year), inside the caller's scope. `attendanceRate` is null: attendance is a
 * deferred module.
 */
export type StudentFilterParams = Omit<StudentListParams, "page" | "pageSize" | "sortBy" | "sortDir">;

/**
 * The students of the caller's scope with their enrollment in the year (`e`),
 * section (`sec`) and grade (`gr`), filtered like the list: the list pages
 * it, the export takes all of it.
 */
export function studentsInYear(f: AccessFilter, params: StudentFilterParams, standing?: Expression<SqlBool>): RawBuilder<unknown> {
  const search = (params.search ?? "").trim();

  const where: Expression<SqlBool>[] = [
    scopeCondition(f, { branch: "e.branch_id", section: "e.section_id" }),
  ];
  if (params.branchId) where.push(sql<SqlBool>`e.branch_id = ${params.branchId}`);
  if (params.sectionId) where.push(sql<SqlBool>`e.section_id = ${params.sectionId}`);
  if (params.gradeId) where.push(sql<SqlBool>`gr.id = ${params.gradeId}`);
  if (params.stageId) where.push(sql<SqlBool>`gr.stage_id = ${params.stageId}`);
  if (params.gender) where.push(sql<SqlBool>`s.gender = ${params.gender}`);
  if (params.status) where.push(sql<SqlBool>`s.status = ${params.status}`);
  if (standing) where.push(standing);
  if (search !== "") {
    const hay = sql<string>`s.full_name || ' ' || s.student_number || ' ' ||
      coalesce((select string_agg(sg.full_name, ' ') from student_guardians x
                join guardians sg on sg.id = x.guardian_id where x.student_id = s.id), '')`;
    where.push(
      sql<SqlBool>`(${wordsIn(search, hay)} or exists (
        select 1 from student_guardians x join guardians sg on sg.id = x.guardian_id
        where x.student_id = s.id and (${phoneHas(search, "sg.phone")} or ${phoneHas(search, "sg.alt_phone")})))`,
    );
  }

  const from = sql`
    from students s
    join lateral (select * from enrollments e0 where e0.student_id = s.id and e0.academic_year_id = ${params.academicYearId}
                  order by e0.start_date desc, e0.created_at asc, e0.id limit 1) e on true
    join sections sec on sec.id = e.section_id
    join grades gr on gr.id = sec.grade_id
    left join lateral (select x.guardian_id from student_guardians x where x.student_id = s.id
                       order by x.is_payer desc, x.is_primary_contact desc, x.created_at asc, x.id limit 1) l on true
    left join guardians g on g.id = l.guardian_id
    left join lateral (select fa.id from student_guardians x join family_accounts fa on fa.guardian_id = x.guardian_id
                       where x.student_id = s.id and x.is_payer limit 1) fam on true
    where ${sql.join(where, sql` and `)}`;
  return from;
}

/**
 * The standing filter: the status is computed, never stored, so the families
 * are worked out first and the list then asks for theirs. It is ignored for a
 * caller with no fees access (it would tell what the row hides), and matches
 * only in the branches where they may see fees.
 */
export async function standingCondition(
  ctx: Ctx,
  f: AccessFilter,
  params: StudentFilterParams,
): Promise<Expression<SqlBool> | undefined> {
  if (!params.standing) return undefined;
  const fees = accessFilter(ctx.actor.grants, "view", "fees");
  if (!can(ctx.actor.grants, "view", "fees")) return undefined;
  const found = await sql<{ id: Id }>`
    select distinct fam.id ${studentsInYear(f, params)} and fam.id is not null`.execute(ctx.db);
  const standings = await standingsOf(ctx.db, found.rows.map((r) => r.id), await todayFor(ctx.db, ctx.now, null), params.academicYearId);
  const wanted = [...standings].flatMap(([id, s]) => (s === params.standing ? [id] : []));
  const inBranch = fees.all ? sql<SqlBool>`true` : sql<SqlBool>`e.branch_id = any(${[...fees.branchIds]}::uuid[])`;
  const orNone = params.standing === "none" ? sql<SqlBool>`fam.id is null` : sql<SqlBool>`false`;
  return sql<SqlBool>`(${inBranch} and (fam.id = any(${wanted}::uuid[]) or ${orNone}))`;
}

export async function listStudents(ctx: Ctx, params: StudentListParams): Promise<Paginated<StudentListItem>> {
  const f = listAccess(ctx.actor, "view", "students");
  const p = readPage(params, STUDENT_PAGE);
  const feesAnywhere = can(ctx.actor.grants, "view", "fees");
  const from = studentsInYear(f, params, await standingCondition(ctx, f, params));

  const total = await sql<{ n: string }>`select count(*) as n ${from}`.execute(ctx.db);
  const dir = p.sortDir === "desc" ? sql`desc` : sql`asc`;
  const rows = await sql<ListRow>`
    select s.id, s.student_number as "studentNumber", s.full_name as "fullName",
      s.photo_attachment_id as "photoAttachmentId", s.gender, s.birth_date::text as "birthDate", s.status,
      e.id as "enrollmentId", e.branch_id as "branchId", e.section_id as "sectionId",
      sec.name as "sectionName", gr.name as "gradeName",
      g.full_name as "guardianName", g.phone as "guardianPhone", fam.id as "familyAccountId"
    ${from}
    order by ${sql.ref(p.column)} ${dir}, s.id asc
    limit ${p.pageSize} offset ${(p.page - 1) * p.pageSize}`.execute(ctx.db);

  const canFees = (branchId: Id) => feesAnywhere && can(ctx.actor.grants, "view", "fees", { branchId });
  const today = await todayFor(ctx.db, ctx.now, null);
  const shown = rows.rows.flatMap((r) => (r.familyAccountId && canFees(r.branchId) ? [r.familyAccountId] : []));
  const standings = await standingsOf(ctx.db, shown, today, params.academicYearId);
  return {
    items: rows.rows.map(
      (r): StudentListItem => ({
        ...r,
        birthDate: day(r.birthDate),
        attendanceRate: null,
        standing: canFees(r.branchId) ? ((r.familyAccountId && standings.get(r.familyAccountId)) || "none") : null,
        familyAccountId: canFees(r.branchId) ? r.familyAccountId : null,
      }),
    ),
    total: Number(total.rows[0]?.n ?? 0),
    page: p.page,
    pageSize: p.pageSize,
  };
}

/** The student's children-of-guardian rows the caller can see (ChildRef). */
async function childrenOf(q: Q, guardianId: Id, f: AccessFilter): Promise<ChildRef[]> {
  const r = await sql<ChildRef>`
    select s.id, s.student_number as "studentNumber", s.full_name as "fullName", s.status
    from student_guardians l join students s on s.id = l.student_id
    where l.guardian_id = ${guardianId} and ${studentVisible(f, "s.id")}
    order by l.created_at, l.id`.execute(q);
  return r.rows;
}

export async function getStudent(ctx: Ctx, id: Id): Promise<StudentDetail> {
  const f = listAccess(ctx.actor, "view", "students");
  const s = await ctx.db.selectFrom("students").selectAll().where("id", "=", id).executeTakeFirst();
  const visible = s
    ? (
        await sql<{ ok: boolean }>`select ${studentVisible(f, "s.id")} as ok from students s where s.id = ${id}`.execute(ctx.db)
      ).rows[0]?.ok
    : false;
  if (!s || !visible) throw notFound("الطالب");

  const enrollments = await sql<
    { row: Record<string, unknown>; yearName: string; branchName: string; sectionName: string; gradeName: string }
  >`
    select to_jsonb(e) as row, y.name as "yearName", b.name as "branchName", sec.name as "sectionName", gr.name as "gradeName"
    from enrollments e
    join academic_years y on y.id = e.academic_year_id
    join branches b on b.id = e.branch_id
    join sections sec on sec.id = e.section_id
    join grades gr on gr.id = sec.grade_id
    where e.student_id = ${id}
    order by e.start_date desc, e.created_at asc, e.id`.execute(ctx.db);
  const enrRows = await ctx.db.selectFrom("enrollments").selectAll().where("studentId", "=", id).execute();
  const byId = new Map(enrRows.map((e) => [e.id, e]));

  const links = await ctx.db
    .selectFrom("studentGuardians")
    .selectAll()
    .where("studentId", "=", id)
    .orderBy("createdAt")
    .orderBy("id")
    .execute();
  const guardians = await ctx.db
    .selectFrom("guardians")
    .selectAll()
    .where("id", "in", links.length ? links.map((l) => l.guardianId) : ["00000000-0000-0000-0000-000000000000"])
    .execute();
  const gById = new Map(guardians.map((g) => [g.id, g]));
  const out: StudentDetail["guardians"] = [];
  for (const link of links) {
    const g = gById.get(link.guardianId);
    if (!g) continue;
    out.push({
      link: linkOf(link),
      guardian: await shapeGuardian(ctx, guardianOf(g)),
      otherChildren: (await childrenOf(ctx.db, g.id, f)).filter((c) => c.id !== id),
    });
  }
  return {
    student: studentOf(s),
    enrollments: enrollments.rows.flatMap((x) => {
      const row = byId.get(String(x.row.id));
      return row
        ? [
            {
              ...enrollmentOf(row),
              academicYearName: x.yearName,
              branchName: x.branchName,
              sectionName: x.sectionName,
              gradeName: x.gradeName,
            },
          ]
        : [];
    }),
    guardians: out,
  };
}

async function requireStudent(q: Q, id: Id): Promise<void> {
  const r = await q.selectFrom("students").select("id").where("id", "=", id).executeTakeFirst();
  if (!r) throw notFound("الطالب");
}

export async function getSensitive(ctx: Ctx, id: Id): Promise<StudentSensitive | null> {
  await requireStudent(ctx.db, id);
  requirePermission(ctx.actor, "view", "student_sensitive", (await placementOf(ctx.db, id)) ?? undefined);
  const r = await ctx.db.selectFrom("studentSensitive").selectAll().where("studentId", "=", id).executeTakeFirst();
  return r ? sensitiveOf(r) : null;
}

export async function getIdentity(ctx: Ctx, id: Id): Promise<StudentIdentity | null> {
  requireModule(ctx.modules, "identity");
  await requireStudent(ctx.db, id);
  requirePermission(ctx.actor, "view", "student_identity", (await placementOf(ctx.db, id)) ?? undefined);
  const r = await ctx.db.selectFrom("studentIdentity").selectAll().where("studentId", "=", id).executeTakeFirst();
  return r ? identityOf(r) : null;
}

/* ---------- duplicate checks ---------- */

type Match = DuplicateStudentCheck["matches"][number];

async function branchNameOf(q: Q, studentId: Id): Promise<string | null> {
  const p = await placementOf(q, studentId);
  if (!p) return null;
  const b = await q.selectFrom("branches").select("name").where("id", "=", p.branchId).executeTakeFirst();
  return b?.name ?? null;
}

async function asMatches(ctx: Ctx, studentIds: Id[], f: AccessFilter): Promise<DuplicateStudentCheck> {
  const shown: Match[] = [];
  let hidden = 0;
  for (const id of studentIds) {
    const vis = (
      await sql<{ ok: boolean }>`select ${studentVisible(f, "s.id")} as ok from students s where s.id = ${id}`.execute(ctx.db)
    ).rows[0]?.ok;
    if (!vis) {
      hidden += 1;
      continue;
    }
    const s = await ctx.db.selectFrom("students").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
    shown.push({
      id: s.id,
      studentNumber: s.studentNumber,
      fullName: s.fullName ?? "",
      status: s.status as Match["status"],
      birthDate: day(s.birthDate),
      branchName: await branchNameOf(ctx.db, s.id),
    });
  }
  return { matches: shown, hiddenCount: hidden };
}

/** Same name and birth date already registered (before saving a student). */
export async function checkDuplicateStudent(
  ctx: Ctx,
  input: { fullName: string; birthDate: string; excludeStudentId?: Id | undefined },
): Promise<DuplicateStudentCheck> {
  const f = listAccess(ctx.actor, "view", "students");
  const r = await sql<{ id: Id }>`
    select id from students
    where arabic_norm(full_name) = arabic_norm(${input.fullName}) and birth_date = ${input.birthDate}::date
      ${input.excludeStudentId ? sql`and id <> ${input.excludeStudentId}` : sql``}
    order by created_at, id`.execute(ctx.db);
  return asMatches(ctx, r.rows.map((x) => x.id), f);
}

/** Same document (type, number, nationality) already held by another student. */
export async function checkDocumentDuplicate(
  ctx: Ctx,
  input: {
    nationality: string | null;
    documentType: string | null;
    documentNumber: string | null;
    excludeStudentId?: Id | undefined;
  },
): Promise<DuplicateStudentCheck> {
  requireModule(ctx.modules, "identity");
  // Only people who may edit identity data are told about other holders.
  listAccess(ctx.actor, "update", "student_identity");
  const f = accessFilter(ctx.actor.grants, "view", "students");
  if (!input.documentNumber || !input.documentType) return { matches: [], hiddenCount: 0 };
  const number = normalizeDocumentNumber(input.documentNumber);
  const r = await sql<{ studentId: Id }>`
    select student_id as "studentId" from student_identity
    where document_type = ${input.documentType} and nationality is not distinct from ${input.nationality}
      and document_number is not null
      and upper(regexp_replace(document_number, '[\\s-]', '', 'g')) = ${number}
      ${input.excludeStudentId ? sql`and student_id <> ${input.excludeStudentId}` : sql``}
    order by created_at, id`.execute(ctx.db);
  return asMatches(ctx, r.rows.map((x) => x.studentId), f);
}

/* ---------- guardians ---------- */

export async function guardiansWithPhone(q: Q, e164: string): Promise<Guardian[]> {
  const r = await q
    .selectFrom("guardians")
    .selectAll()
    .where((eb) => eb.or([eb("phone", "=", e164), eb("altPhone", "=", e164)]))
    .orderBy("createdAt")
    .orderBy("id")
    .execute();
  return r.map(guardianOf);
}

async function reachableGuardians(ctx: Ctx, f: AccessFilter, search: string, limit: number | null): Promise<Guardian[]> {
  const r = await sql<Record<string, unknown>>`
    select g.* from guardians g
    where ${guardianReachable(f, "g.id")}
      and (${wordsIn(search, sql<string>`g.full_name`)} or ${phoneHas(search, "g.phone")} or ${phoneHas(search, "g.alt_phone")})
    order by g.created_at, g.id ${limit === null ? sql`` : sql`limit ${limit}`}`.execute(ctx.db);
  const ids = r.rows.map((x) => String(x.id));
  if (ids.length === 0) return [];
  const rows = await ctx.db.selectFrom("guardians").selectAll().where("id", "in", ids).execute();
  const by = new Map(rows.map((g) => [g.id, g]));
  return ids.flatMap((id) => {
    const g = by.get(id);
    return g ? [guardianOf(g)] : [];
  });
}

export async function searchGuardians(ctx: Ctx, query: string): Promise<Guardian[]> {
  const f = listAccess(ctx.actor, "view", "guardians");
  if (query.trim().length < 2) return [];
  return shapeGuardians(ctx, await reachableGuardians(ctx, f, query, 20));
}

export async function lookupGuardians(ctx: Ctx, query: string): Promise<GuardianLookup[]> {
  const f = listAccess(ctx.actor, "view", "guardians");
  if (query.trim().length < 2) return [];
  const sf = accessFilter(ctx.actor.grants, "view", "students");
  const found = await reachableGuardians(ctx, f, query, 8);
  const out: GuardianLookup[] = [];
  for (const g of found) {
    const links = (
      await sql<{ studentId: Id; relation: GuardianLookup["relation"]; isPayer: boolean }>`
        select l.student_id as "studentId", l.relation, l.is_payer as "isPayer"
        from student_guardians l where l.guardian_id = ${g.id} and ${studentVisible(sf, "l.student_id")}
        order by l.created_at, l.id`.execute(ctx.db)
    ).rows;
    const counts = new Map<GuardianLookup["relation"], number>();
    for (const l of links) counts.set(l.relation, (counts.get(l.relation) ?? 0) + 1);
    const relation = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "father";
    const isPayer = links.some((l) => l.isPayer);
    const payers = links.length
      ? (
          await sql<{ guardianId: Id }>`
            select distinct p.guardian_id as "guardianId" from student_guardians p
            where p.is_payer and p.student_id = any(${links.map((l) => l.studentId)}::uuid[])`.execute(ctx.db)
        ).rows
      : [];
    const payerRow =
      !isPayer && payers.length === 1 && payers[0]
        ? await ctx.db.selectFrom("guardians").select(["id", "fullName", "phone"]).where("id", "=", payers[0].guardianId).executeTakeFirst()
        : undefined;
    const kids = await childrenOf(ctx.db, g.id, sf);
    const withGrades: GuardianLookup["children"] = [];
    for (const c of kids) {
      const gr = await sql<{ name: string }>`
        select gr.name from enrollments e
        join academic_years y on y.id = e.academic_year_id and y.is_current and y.archived_at is null
        join sections sec on sec.id = e.section_id join grades gr on gr.id = sec.grade_id
        where e.student_id = ${c.id} and e.status = 'active' limit 1`.execute(ctx.db);
      withGrades.push({ ...c, gradeName: gr.rows[0]?.name ?? null });
    }
    out.push({
      guardian: await shapeGuardian(ctx, g),
      relation,
      isPayer,
      payer: payerRow ? { id: payerRow.id, fullName: payerRow.fullName, phone: payerRow.phone } : null,
      children: withGrades,
    });
  }
  return out;
}

/** Before creating a guardian: does this number exist already? (analysis §5.2) */
export async function checkGuardianPhone(ctx: Ctx, phone: string, branchId: Id | null): Promise<GuardianPhoneCheck> {
  const f = listAccess(ctx.actor, "view", "guardians");
  const e164 = normalizePhone(phone, await countryCodeFor(ctx.db, branchId));
  if (!e164) return { phone: null, exists: false, guardian: null, children: [] };
  const found = (await guardiansWithPhone(ctx.db, e164))[0];
  if (!found) return { phone: e164, exists: false, guardian: null, children: [] };
  const reach = (
    await sql<{ ok: boolean }>`select ${guardianReachable(f, "g.id")} as ok from guardians g where g.id = ${found.id}`.execute(ctx.db)
  ).rows[0]?.ok;
  // A guardian of another branch exists but is not shown (limited scope).
  if (!reach) return { phone: e164, exists: true, guardian: null, children: [] };
  return {
    phone: e164,
    exists: true,
    guardian: await shapeGuardian(ctx, found),
    children: await childrenOf(ctx.db, found.id, accessFilter(ctx.actor.grants, "view", "students")),
  };
}

export type GuardianListParams = {
  search?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
  sortBy?: string | undefined;
  sortDir?: "asc" | "desc" | undefined;
};

const GUARDIAN_PAGE: PageSpec = {
  sorts: { fullName: "g.full_name", childrenCount: "kids" },
  defaultSort: "fullName",
  idColumn: "g.id",
};

export async function listGuardians(ctx: Ctx, params: GuardianListParams): Promise<Paginated<GuardianListItem>> {
  const f = listAccess(ctx.actor, "view", "guardians");
  const sf = accessFilter(ctx.actor.grants, "view", "students");
  const p = readPage(params, GUARDIAN_PAGE);
  const search = (params.search ?? "").trim();
  const where: Expression<SqlBool>[] = [guardianReachable(f, "g.id")];
  if (search !== "")
    where.push(
      sql<SqlBool>`(${wordsIn(search, sql<string>`g.full_name`)} or ${phoneHas(search, "g.phone")} or ${phoneHas(search, "g.alt_phone")})`,
    );
  const kids = sql`(select count(*) from student_guardians kl where kl.guardian_id = g.id and ${studentVisible(sf, "kl.student_id")})`;
  const total = await sql<{ n: string }>`select count(*) as n from guardians g where ${sql.join(where, sql` and `)}`.execute(ctx.db);
  const dir = p.sortDir === "desc" ? sql`desc` : sql`asc`;
  const orderCol = p.column === "kids" ? kids : sql.ref(p.column);
  const rows = await sql<{ id: Id; kids: string }>`
    select g.id, ${kids} as kids from guardians g where ${sql.join(where, sql` and `)}
    order by ${orderCol} ${dir}, g.id asc
    limit ${p.pageSize} offset ${(p.page - 1) * p.pageSize}`.execute(ctx.db);
  const items: GuardianListItem[] = [];
  for (const r of rows.rows) {
    const g = await ctx.db.selectFrom("guardians").selectAll().where("id", "=", r.id).executeTakeFirstOrThrow();
    const names = await sql<{ name: string }>`
      select distinct b.name from student_guardians kl join enrollments e on e.student_id = kl.student_id
      join branches b on b.id = e.branch_id
      where kl.guardian_id = ${r.id} and ${studentVisible(sf, "kl.student_id")}
      order by b.name`.execute(ctx.db);
    items.push({
      ...(await shapeGuardian(ctx, guardianOf(g))),
      childrenCount: Number(r.kids),
      branchNames: names.rows.map((x) => x.name),
    });
  }
  return { items, total: Number(total.rows[0]?.n ?? 0), page: p.page, pageSize: p.pageSize };
}

export async function getGuardian(ctx: Ctx, id: Id): Promise<GuardianDetail> {
  const f = listAccess(ctx.actor, "view", "guardians");
  const g = await ctx.db.selectFrom("guardians").selectAll().where("id", "=", id).executeTakeFirst();
  const reach = g
    ? (await sql<{ ok: boolean }>`select ${guardianReachable(f, "g.id")} as ok from guardians g where g.id = ${id}`.execute(ctx.db)).rows[0]?.ok
    : false;
  if (!g || !reach) throw notFound("ولي الأمر");
  const sf = accessFilter(ctx.actor.grants, "view", "students");
  const kids = await childrenOf(ctx.db, id, sf);
  const fam = await ctx.db.selectFrom("familyAccounts").select("id").where("guardianId", "=", id).executeTakeFirst();
  const seesFees =
    kids.length === 0 ||
    (await Promise.all(kids.map(async (c) => can(ctx.actor.grants, "view", "fees", { branchId: (await placementOf(ctx.db, c.id))?.branchId ?? null })))).some(Boolean);
  const today = await todayFor(ctx.db, ctx.now, null);
  // Each child shows the status of its own payer's family, all years.
  const payerFamily = new Map(
    kids.length
      ? (
          await sql<{ studentId: Id; familyId: Id }>`
            select l.student_id as "studentId", fa.id as "familyId" from student_guardians l
            join family_accounts fa on fa.guardian_id = l.guardian_id
            where l.is_payer and l.student_id = any(${kids.map((k) => k.id)}::uuid[])`.execute(ctx.db)
        ).rows.map((r) => [r.studentId, r.familyId] as const)
      : [],
  );
  const standings = await standingsOf(ctx.db, [...payerFamily.values()], today);
  const [own] = seesFees && fam ? await loadFamilies(ctx.db, [fam.id]) : [];
  const children: GuardianDetail["children"] = [];
  for (const c of kids) {
    const link = await ctx.db
      .selectFrom("studentGuardians")
      .selectAll()
      .where("studentId", "=", c.id)
      .where("guardianId", "=", id)
      .executeTakeFirst();
    const enr = await sql<{ branchId: Id; branchName: string; gradeName: string; sectionName: string }>`
      select e.branch_id as "branchId", b.name as "branchName", gr.name as "gradeName", sec.name as "sectionName"
      from enrollments e join branches b on b.id = e.branch_id join sections sec on sec.id = e.section_id
      join grades gr on gr.id = sec.grade_id
      where e.student_id = ${c.id}
      order by (e.academic_year_id = (select id from academic_years where is_current and archived_at is null limit 1)) desc,
               e.start_date desc, e.created_at asc limit 1`.execute(ctx.db);
    const e = enr.rows[0];
    children.push({
      ...c,
      relation: (link?.relation ?? "other") as GuardianDetail["children"][number]["relation"],
      isPayer: link?.isPayer ?? false,
      branchName: e?.branchName ?? null,
      gradeName: e?.gradeName ?? null,
      sectionName: e?.sectionName ?? null,
      standing: can(ctx.actor.grants, "view", "fees", { branchId: e?.branchId ?? null })
        ? ((payerFamily.get(c.id) && standings.get(payerFamily.get(c.id) ?? "")) || "none")
        : null,
    });
  }
  return {
    guardian: await shapeGuardian(ctx, guardianOf(g)),
    familyAccountId: seesFees ? (fam?.id ?? null) : null,
    children,
    // The balance is the payer's family account (DEC-024), all years.
    balances: seesFees
      ? (own ? summariesOf(own, today) : []).map((x) => ({
          currency: x.currency,
          remainingMinor: x.remainingMinor,
          overdueMinor: x.overdueMinor,
        }))
      : null,
  };
}
