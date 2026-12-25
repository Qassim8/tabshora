/**
 * Daily attendance (docs/server/02-api.md §7.9.2, DEC-051): the day's
 * sections, one section's sheet, saving it, and «سجل الغياب». SQL counts, the
 * rules are `shared/attendance.ts`, the messages the mock's.
 */
import { sql, type SqlBool } from "kysely";
import {
  ATTENDANCE_CHANGED,
  ATTENDANCE_REASON,
  ATTENDANCE_YEAR_ARCHIVED,
  NO_GUARDIAN,
  attendanceDateProblem,
  attendanceDayOf,
  attendanceDaysOf,
  attendanceRate,
  byAbsence,
  byFollowUp,
  bySection,
  editNeedsReason,
  followUpFrom,
  isNotified,
  noCounts,
  sheetProblem,
  sheetVersion,
  sumCounts,
} from "@/shared/attendance";
import { conflict, notFound, validation } from "@/shared/errors";
import { can } from "@/shared/permissions";
import { periodProblem } from "@/shared/reports";
import {
  AbsenceNoticeInput,
  AttendancePolicy,
  AttendancePolicyPatch,
  SaveAttendanceInput,
  type AbsenceFollowUp,
  type AbsenceReport,
  type AttendanceCounts,
  type AttendanceDay,
  type AttendanceSession,
  type AttendanceSessionInfo,
  type AttendanceSheet,
  type AttendanceStatus,
  type Id,
  type IsoDate,
  type SectionRegister,
  type StudentAttendance,
} from "@/shared/schemas";
import type { Db, Tx } from "../db";
import { inTransaction } from "../db/transaction";
import { listAccess, requirePermission, requireRow, scopeCondition } from "./access";
import { writeAudit } from "./audit";
import { snapshot } from "./cash/read";
import { runIdempotent } from "./idempotency";
import { day, parse, ts, tsN, type Ctx } from "./setup/common";
import { attendancePolicyOf } from "./setup/school";
import { todayFor } from "./students/common";

type YearScope = { branchId: Id | null; academicYearId: Id };
type CountRow = Record<keyof AttendanceCounts, string>;

const countsOf = (r: CountRow): AttendanceCounts => ({
  present: Number(r.present),
  late: Number(r.late),
  absent: Number(r.absent),
  excused: Number(r.excused),
});
const COUNTS = sql`count(*) filter (where r.status = 'present') as present, count(*) filter (where r.status = 'late') as late,
  count(*) filter (where r.status = 'absent') as absent, count(*) filter (where r.status = 'excused') as excused`;

const branchIs = (column: string, branchId: Id | null) =>
  branchId ? sql<SqlBool>`${sql.ref(column)} = ${branchId}` : sql<SqlBool>`true`;

async function yearOf(q: Db | Tx, id: Id) {
  const y = await q.selectFrom("academicYears").select(["startDate", "endDate", "archivedAt"]).where("id", "=", id).executeTakeFirst();
  if (!y) throw notFound("العام الدراسي");
  return { startDate: day(y.startDate), endDate: day(y.endDate), archived: y.archivedAt !== null };
}

/** Whose section it is, for the permission checks; not found when there is none the caller may see. */
async function sectionOf(q: Db | Tx, ctx: Ctx, sectionId: Id) {
  listAccess(ctx.actor, "view", "attendance");
  const s = await q.selectFrom("sections").select(["id", "branchId", "academicYearId"]).where("id", "=", sectionId).executeTakeFirst();
  requireRow(ctx.actor, "view", "attendance", s && { branchId: s.branchId, sectionId: s.id }, "الشعبة");
  if (!s) throw notFound("الشعبة");
  return s;
}

const maySave = (ctx: Ctx, branchId: Id, sectionId: Id, recorded: boolean) =>
  can(ctx.actor.grants, recorded ? "update" : "create", "attendance", { branchId, sectionId });

type InfoRow = { takenByName: string | null; takenAt: Date | string | null; updatedByName: string | null; updatedAt: Date | string | null };
const infoOf = (r: InfoRow): AttendanceSessionInfo | null =>
  r.takenAt === null
    ? null
    : { takenByName: r.takenByName ?? "", takenAt: ts(r.takenAt), updatedByName: r.updatedByName, updatedAt: tsN(r.updatedAt) };

/* ---------- reads ---------- */

/** `GET /attendance/day`: every section with students on that day. */
export function attendanceDay(ctx: Ctx, q: YearScope & { date?: IsoDate }): Promise<AttendanceDay> {
  const f = listAccess(ctx.actor, "view", "attendance");
  return snapshot(ctx, async (tx) => {
    const year = await yearOf(tx, q.academicYearId);
    const today = await todayFor(tx, ctx.now, q.branchId);
    const date = q.date ?? attendanceDayOf(today, year);
    const problem = attendanceDateProblem(date, today, year);
    const { rows } = await sql<InfoRow & CountRow & {
      sectionId: Id; sectionName: string; gradeName: string; branchId: Id; branchName: string;
      stageOrder: number; gradeOrder: number; students: string; sessionId: Id | null;
    }>`
      select s.id as section_id, s.name as section_name, g.name as grade_name, b.id as branch_id, b.name as branch_name,
        st."order" as stage_order, g."order" as grade_order, e.n as students,
        a.id as session_id, a.taken_at, a.updated_at, t.full_name as taken_by_name, u.full_name as updated_by_name,
        c.present, c.late, c.absent, c.excused
      from sections s join grades g on g.id = s.grade_id join stages st on st.id = g.stage_id join branches b on b.id = s.branch_id
      cross join lateral (select count(*) as n from enrollments e where e.section_id = s.id
        and e.start_date <= ${date}::date and (e.end_date is null or e.end_date >= ${date}::date)) e
      left join attendance_sessions a on a.section_id = s.id and a.date = ${date}::date and a.period = 0
      left join users t on t.id = a.taken_by left join users u on u.id = a.updated_by
      cross join lateral (select ${COUNTS} from attendance_records r where r.session_id = a.id) c
      where s.academic_year_id = ${q.academicYearId} and ${branchIs("s.branch_id", q.branchId)}
        and ${scopeCondition(f, { branch: "s.branch_id", section: "s.id" })}
        and (e.n > 0 or a.id is not null)`.execute(tx);
    const sections = rows
      .map((r) => ({ ...r, stageOrder: Number(r.stageOrder), gradeOrder: Number(r.gradeOrder) }))
      .sort(bySection)
      .map((r) => ({
        sectionId: r.sectionId,
        sectionName: r.sectionName,
        gradeName: r.gradeName,
        branchId: r.branchId,
        branchName: r.branchName,
        students: Number(r.students),
        session: infoOf(r),
        counts: r.sessionId ? countsOf(r) : null,
        canSave: problem === null && !year.archived && Number(r.students) > 0 && maySave(ctx, r.branchId, r.sectionId, r.sessionId !== null),
      }));
    const counts = sumCounts(sections.flatMap((s) => (s.counts ? [s.counts] : [])));
    return { date, today, problem, sections, counts, rate: attendanceRate(counts) };
  });
}

/** `GET /attendance/sheet`: the section's students on that day, with what was recorded. */
export function attendanceSheet(ctx: Ctx, q: { sectionId: Id; date: IsoDate }): Promise<AttendanceSheet> {
  return snapshot(ctx, async (tx) => {
    const section = await sectionOf(tx, ctx, q.sectionId);
    const year = await yearOf(tx, section.academicYearId);
    const today = await todayFor(tx, ctx.now, section.branchId);
    const problem = attendanceDateProblem(q.date, today, year);
    const head = await sql<InfoRow & { sectionName: string; gradeName: string; branchName: string }>`
      select s.name as section_name, g.name as grade_name, b.name as branch_name,
        a.taken_at, a.updated_at, t.full_name as taken_by_name, u.full_name as updated_by_name
      from sections s join grades g on g.id = s.grade_id join branches b on b.id = s.branch_id
      left join attendance_sessions a on a.section_id = s.id and a.date = ${q.date}::date and a.period = 0
      left join users t on t.id = a.taken_by left join users u on u.id = a.updated_by
      where s.id = ${section.id}`.execute(tx);
    const h = head.rows[0];
    if (!h) throw notFound("الشعبة");
    const { rows } = await sql<{ enrollmentId: Id; studentId: Id; fullName: string; status: AttendanceStatus | null; note: string | null }>`
      select e.id as enrollment_id, e.student_id, s.full_name, r.status, r.note
      from enrollments e join students s on s.id = e.student_id
      left join attendance_sessions a on a.section_id = e.section_id and a.date = ${q.date}::date and a.period = 0
      left join attendance_records r on r.session_id = a.id and r.enrollment_id = e.id
      where e.section_id = ${section.id} and e.start_date <= ${q.date}::date and (e.end_date is null or e.end_date >= ${q.date}::date)`.execute(tx);
    const session = infoOf(h);
    return {
      sectionId: section.id,
      sectionName: h.sectionName,
      gradeName: h.gradeName,
      branchId: section.branchId,
      branchName: h.branchName,
      date: q.date,
      today,
      session,
      rows: rows
        .map(({ enrollmentId, studentId, fullName, status, note }) => ({ enrollmentId, studentId, fullName, status, note }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName, "ar")),
      canSave: problem === null && !year.archived && rows.length > 0 && maySave(ctx, section.branchId, section.id, session !== null),
      problem,
    };
  });
}

/** `GET /attendance/absences`: added up in the database, one row a day and one a student. */
export function absences(ctx: Ctx, q: YearScope & { from: IsoDate; to: IsoDate }): Promise<AbsenceReport> {
  const f = listAccess(ctx.actor, "view", "attendance");
  const why = periodProblem({ kind: "custom", from: q.from, to: q.to });
  if (why) throw validation(why);
  return snapshot(ctx, async (tx) => {
    await yearOf(tx, q.academicYearId);
    const sessions = sql`attendance_sessions a join attendance_records r on r.session_id = a.id
      where a.academic_year_id = ${q.academicYearId} and a.date between ${q.from}::date and ${q.to}::date
        and ${branchIs("a.branch_id", q.branchId)} and ${scopeCondition(f, { branch: "a.branch_id", section: "a.section_id" })}`;
    const days = await sql<CountRow & { date: Date | string }>`
      select a.date, ${COUNTS} from ${sessions} group by a.date order by a.date`.execute(tx);
    const students = await sql<CountRow & {
      studentId: Id; fullName: string; lastAbsence: Date | string | null;
      sectionId: Id; sectionName: string; gradeName: string; branchId: Id; branchName: string;
    }>`
      with own as (
        select r.student_id, ${COUNTS}, max(a.date) filter (where r.status in ('absent','excused')) as last_absence,
          (array_agg(a.section_id order by a.date desc))[1] as section_id
        from ${sessions} group by r.student_id)
      select o.*, s.full_name, x.name as section_name, g.name as grade_name, b.id as branch_id, b.name as branch_name
      from own o join students s on s.id = o.student_id join sections x on x.id = o.section_id
        join grades g on g.id = x.grade_id join branches b on b.id = x.branch_id
      where o.absent + o.excused + o.late > 0`.execute(tx);
    const list = days.rows.map((d) => ({ date: day(d.date), counts: countsOf(d) }));
    const counts = sumCounts(list.map((d) => d.counts));
    return {
      from: q.from,
      to: q.to,
      today: await todayFor(tx, ctx.now, q.branchId),
      counts,
      rate: attendanceRate(counts),
      days: list.map((d) => ({ ...d, rate: attendanceRate(d.counts) })),
      students: students.rows
        .map((r) => ({
          studentId: r.studentId,
          fullName: r.fullName,
          sectionId: r.sectionId,
          sectionName: r.sectionName,
          gradeName: r.gradeName,
          branchId: r.branchId,
          branchName: r.branchName,
          counts: countsOf(r),
          lastAbsence: r.lastAbsence === null ? null : day(r.lastAbsence),
        }))
        .sort(byAbsence),
    };
  });
}

/** `GET /attendance/student`: one student's days in the year, within the caller's sections. */
export function studentAttendance(ctx: Ctx, q: { studentId: Id; academicYearId: Id }): Promise<StudentAttendance> {
  const f = listAccess(ctx.actor, "view", "attendance");
  return snapshot(ctx, async (tx) => {
    const year = await yearOf(tx, q.academicYearId);
    const reachable = await sql`select 1 from enrollments e where e.student_id = ${q.studentId}
      and e.academic_year_id = ${q.academicYearId} and ${scopeCondition(f, { branch: "e.branch_id", section: "e.section_id" })} limit 1`.execute(tx);
    if (reachable.rows.length === 0) throw notFound("الطالب");
    const { rows } = await sql<{ date: Date | string; status: AttendanceStatus; note: string | null }>`
      select a.date, r.status, r.note from attendance_records r join attendance_sessions a on a.id = r.session_id
      where r.student_id = ${q.studentId} and a.academic_year_id = ${q.academicYearId}
        and ${scopeCondition(f, { branch: "a.branch_id", section: "a.section_id" })}
      order by a.date`.execute(tx);
    const counts = noCounts();
    for (const r of rows) counts[r.status] += 1;
    return {
      studentId: q.studentId,
      today: await todayFor(tx, ctx.now, null),
      from: year.startDate,
      to: year.endDate,
      counts,
      rate: attendanceRate(counts),
      days: rows.map((r) => ({ date: day(r.date), status: r.status, note: r.note })),
    };
  });
}

/** `GET /attendance/register`: a section's students against the school days of a month. */
export function sectionRegister(ctx: Ctx, q: { sectionId: Id; month: string }): Promise<SectionRegister> {
  return snapshot(ctx, async (tx) => {
    const section = await sectionOf(tx, ctx, q.sectionId);
    const dates = attendanceDaysOf(q.month, await yearOf(tx, section.academicYearId));
    const { rows: heads } = await sql<{ sectionName: string; gradeName: string; branchName: string }>`
      select s.name as section_name, g.name as grade_name, b.name as branch_name
      from sections s join grades g on g.id = s.grade_id join branches b on b.id = s.branch_id where s.id = ${section.id}`.execute(tx);
    const head = heads[0];
    if (!head) throw notFound("الشعبة");
    const sessions = await sql<{ date: Date | string }>`
      select date from attendance_sessions where section_id = ${section.id} and period = 0 and date = any(${dates}::date[])`.execute(tx);
    const recorded = new Set(sessions.rows.map((r) => day(r.date)));
    // Everyone in the section on one of these days, with what was recorded.
    const { rows } = await sql<{ studentId: Id; fullName: string; marks: Record<IsoDate, AttendanceStatus> | null }>`
      with marks as (
        select r.student_id, jsonb_object_agg(a.date::text, r.status) as marks
        from attendance_sessions a join attendance_records r on r.session_id = a.id
        where a.section_id = ${section.id} and a.period = 0 and a.date = any(${dates}::date[]) group by r.student_id),
      placed as (
        select distinct e.student_id from enrollments e join unnest(${dates}::date[]) d(day)
          on e.start_date <= d.day and (e.end_date is null or e.end_date >= d.day)
        where e.section_id = ${section.id})
      select s.id as student_id, s.full_name, m.marks
      from students s left join marks m on m.student_id = s.id
      where m.student_id is not null or s.id in (select student_id from placed)`.execute(tx);
    return {
      sectionId: section.id,
      sectionName: head.sectionName,
      gradeName: head.gradeName,
      branchId: section.branchId,
      branchName: head.branchName,
      month: q.month,
      today: await todayFor(tx, ctx.now, section.branchId),
      days: dates.map((date) => ({ date, recorded: recorded.has(date) })),
      students: rows
        .map(({ studentId, fullName, marks }) => {
          const statuses = dates.map((d) => marks?.[d] ?? null);
          const counts = noCounts();
          for (const s of statuses) if (s) counts[s] += 1;
          return { studentId, fullName, statuses, counts, rate: attendanceRate(counts) };
        })
        .sort((a, b) => a.fullName.localeCompare(b.fullName, "ar") || a.studentId.localeCompare(b.studentId)),
    };
  });
}

/* ---------- following up absences (DEC-052) ---------- */

const policyOf = async (q: Db | Tx) =>
  attendancePolicyOf((await q.selectFrom("schoolSettings").select("attendancePolicy").executeTakeFirstOrThrow()).attendancePolicy);

/** `GET /attendance/follow-up`: the students enrolled now who reached the policy's limit. */
export function followUp(ctx: Ctx, q: YearScope): Promise<AbsenceFollowUp> {
  const f = listAccess(ctx.actor, "view", "attendance");
  return snapshot(ctx, async (tx) => {
    await yearOf(tx, q.academicYearId);
    const today = await todayFor(tx, ctx.now, q.branchId);
    const policy = await policyOf(tx);
    const from = followUpFrom(today, policy.windowDays);
    const { rows } = await sql<CountRow & {
      studentId: Id; fullName: string; lastAbsence: Date | string;
      sectionId: Id; sectionName: string; gradeName: string; branchId: Id; branchName: string;
      guardianName: string | null; guardianPhone: string | null;
      noticeAt: Date | string | null; noticeBy: string | null; noticeDay: string | null;
    }>`
      with own as (
        select r.student_id, ${COUNTS}, max(a.date) filter (where r.status = 'absent') as last_absence
        from attendance_sessions a join attendance_records r on r.session_id = a.id
        where a.academic_year_id = ${q.academicYearId} and a.date between ${from}::date and ${today}::date
          and ${scopeCondition(f, { branch: "a.branch_id", section: "a.section_id" })}
        group by r.student_id having count(*) filter (where r.status = 'absent') >= ${policy.absenceLimit})
      select o.*, s.full_name, x.id as section_id, x.name as section_name, g.name as grade_name, b.id as branch_id, b.name as branch_name,
        c.full_name as guardian_name, c.phone as guardian_phone,
        n.at as notice_at, n.full_name as notice_by,
        (n.at at time zone coalesce(b.timezone, sc.timezone))::date::text as notice_day
      from own o join students s on s.id = o.student_id
        join enrollments e on e.student_id = s.id and e.academic_year_id = ${q.academicYearId} and e.status = 'active'
        join sections x on x.id = e.section_id join grades g on g.id = x.grade_id join branches b on b.id = e.branch_id
        cross join school_settings sc
        left join lateral (select gu.full_name, gu.phone from student_guardians l join guardians gu on gu.id = l.guardian_id
          where l.student_id = s.id order by l.is_primary_contact desc, l.is_payer desc, l.created_at, l.id limit 1) c on true
        left join lateral (select au.at, u.full_name from audit_logs au left join users u on u.id = au.actor_id
          where au.action = 'attendance.notify' and au.entity_type = 'student' and au.entity_id = s.id
          order by au.at desc limit 1) n on true
      where ${branchIs("e.branch_id", q.branchId)} and ${scopeCondition(f, { branch: "e.branch_id", section: "e.section_id" })}`.execute(tx);
    return {
      from,
      today,
      policy,
      rows: rows
        .map((r) => {
          const scope = { branchId: r.branchId, sectionId: r.sectionId };
          const guardian =
            r.guardianName !== null && r.guardianPhone !== null && can(ctx.actor.grants, "view", "guardians", scope)
              ? { fullName: r.guardianName, phone: r.guardianPhone }
              : null;
          const lastAbsence = day(r.lastAbsence);
          return {
            studentId: r.studentId,
            fullName: r.fullName,
            sectionId: r.sectionId,
            sectionName: r.sectionName,
            gradeName: r.gradeName,
            branchId: r.branchId,
            branchName: r.branchName,
            counts: countsOf(r),
            lastAbsence,
            guardian,
            lastNoticeAt: tsN(r.noticeAt),
            lastNoticeByName: r.noticeBy,
            notified: isNotified(lastAbsence, r.noticeDay),
            canNotify: guardian !== null && can(ctx.actor.grants, "update", "attendance", scope),
          };
        })
        .sort(byFollowUp),
    };
  });
}

/** `POST /attendance/notices`: WhatsApp was opened to the guardian; one row in the log, once per key. */
export async function recordNotice(ctx: Ctx, key: string, raw: unknown): Promise<{ at: string }> {
  const input = parse(AbsenceNoticeInput, raw);
  listAccess(ctx.actor, "view", "attendance");
  const e = await ctx.db.selectFrom("enrollments").select(["branchId", "sectionId"])
    .where("studentId", "=", input.studentId).where("academicYearId", "=", input.academicYearId).where("status", "=", "active").executeTakeFirst();
  requireRow(ctx.actor, "view", "attendance", e, "الطالب");
  requirePermission(ctx.actor, "update", "attendance", e);
  requirePermission(ctx.actor, "view", "guardians", e);
  const out = await runIdempotent(ctx.db, { userId: ctx.actor.userId, key, route: "POST /attendance/notices", body: input, now: ctx.now }, async (tx) => {
    const guardian = await tx.selectFrom("studentGuardians").select("id").where("studentId", "=", input.studentId).executeTakeFirst();
    if (!guardian) throw validation(NO_GUARDIAN);
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      action: "attendance.notify",
      entityType: "student",
      entityId: input.studentId,
      branchId: e?.branchId ?? null,
      after: { channel: "whatsapp" },
      requestId: ctx.requestId,
      at: ctx.now,
    });
    return { status: 201, body: { at: ctx.now.toISOString() } };
  });
  return out.body as { at: string };
}

/** `PATCH /attendance/policy`: only the fields that changed (DEC-046). */
export async function updatePolicy(ctx: Ctx, raw: unknown): Promise<AttendancePolicy> {
  requirePermission(ctx.actor, "update", "school_settings", { branchId: null });
  const patch = parse(AttendancePolicyPatch, raw);
  return inTransaction(ctx.db, async (tx) => {
    const school = await tx.selectFrom("schoolSettings").select(["id", "attendancePolicy"]).forUpdate().executeTakeFirstOrThrow();
    const before = attendancePolicyOf(school.attendancePolicy);
    if (Object.keys(patch).length === 0) return before;
    const after = AttendancePolicy.parse({ ...before, ...patch });
    await tx.updateTable("schoolSettings").set({ attendancePolicy: JSON.stringify(after), updatedAt: ctx.now }).where("id", "=", school.id).execute();
    await writeAudit(tx, {
      actorId: ctx.actor.userId, action: "attendance.policy", entityType: "school", entityId: school.id,
      before, after, requestId: ctx.requestId,
    });
    return after;
  });
}

/* ---------- the write ---------- */

const ROUTE = "PUT /attendance/sheet";

/**
 * `PUT /attendance/sheet`: the whole section at once. Two people on the same
 * section and day wait for each other on a lock, and the second is told the
 * sheet changed (`version`) instead of writing over the first.
 */
export async function saveSheet(ctx: Ctx, key: string, raw: unknown): Promise<AttendanceSession> {
  const input = parse(SaveAttendanceInput, raw);
  const section = await sectionOf(ctx.db, ctx, input.sectionId);
  const recorded = await sessionOf(ctx.db, section.id, input.date);
  requirePermission(ctx.actor, recorded ? "update" : "create", "attendance", { branchId: section.branchId, sectionId: section.id });

  const out = await runIdempotent(ctx.db, { userId: ctx.actor.userId, key, route: ROUTE, body: input, now: ctx.now }, async (tx) => {
    await sql`select pg_advisory_xact_lock(hashtext(${`tabshora:attendance:${section.id}:${input.date}`}))`.execute(tx);
    const year = await yearOf(tx, section.academicYearId);
    if (year.archived) throw conflict(ATTENDANCE_YEAR_ARCHIVED);
    const today = await todayFor(tx, ctx.now, section.branchId);
    const why = attendanceDateProblem(input.date, today, year);
    if (why) throw validation(why);

    const before = await sessionOf(tx, section.id, input.date);
    if (sheetVersion(before) !== input.version) throw conflict(ATTENDANCE_CHANGED);
    const reason = input.editReason || null;
    if (before && !reason && editNeedsReason(input.date, today)) throw validation(ATTENDANCE_REASON);

    // Held, so a transfer or a withdrawal cannot change the list meanwhile.
    const { rows: enrolled } = await sql<{ id: Id; studentId: Id }>`
      select id, student_id from enrollments where section_id = ${section.id}
        and start_date <= ${input.date}::date and (end_date is null or end_date >= ${input.date}::date) for share`.execute(tx);
    const studentOf = new Map(enrolled.map((e) => [e.id, e.studentId]));
    const wrong = sheetProblem(new Set(studentOf.keys()), input.records);
    if (wrong) throw validation(wrong);

    const old = before
      ? await tx.selectFrom("attendanceRecords").select(["enrollmentId", "status", "note"]).where("sessionId", "=", before.id).execute()
      : [];
    const oldOf = new Map(old.map((r) => [r.enrollmentId, r]));
    const oldCounts = before ? await countsIn(tx, before.id) : undefined;

    const session = sessionRow(
      before
        ? await tx.updateTable("attendanceSessions").set({ updatedBy: ctx.actor.userId, updatedAt: ctx.now })
            .where("id", "=", before.id).returningAll().executeTakeFirstOrThrow()
        : await tx.insertInto("attendanceSessions")
            .values({
              sectionId: section.id, branchId: section.branchId, academicYearId: section.academicYearId,
              date: input.date, period: 0, takenBy: ctx.actor.userId, takenAt: ctx.now,
            })
            .returningAll().executeTakeFirstOrThrow(),
    );

    const changes: { studentId: Id; from: string; to: string }[] = [];
    const rows = input.records.flatMap((r) => {
      const was = oldOf.get(r.enrollmentId);
      const note = r.note || null;
      if (was && was.status === r.status && was.note === note) return [];
      const studentId = studentOf.get(r.enrollmentId) ?? "";
      if (was && was.status !== r.status) changes.push({ studentId, from: was.status, to: r.status });
      return [{ sessionId: session.id, enrollmentId: r.enrollmentId, studentId, status: r.status, note, editReason: was ? reason : null }];
    });
    if (rows.length > 0)
      await tx.insertInto("attendanceRecords").values(rows)
        .onConflict((c) => c.columns(["sessionId", "enrollmentId"]).doUpdateSet((e) => ({
          status: e.ref("excluded.status"), note: e.ref("excluded.note"), editReason: e.ref("excluded.editReason"),
        }))).execute();

    // The notes stay out of the log: they may speak of a student's health.
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      action: before ? "attendance.update" : "attendance.create",
      entityType: "attendance_session",
      entityId: session.id,
      branchId: session.branchId,
      before: before && { ...before, counts: oldCounts },
      after: { ...session, counts: await countsIn(tx, session.id), ...(before ? { changes } : {}) },
      reason: before ? reason : null,
      requestId: ctx.requestId,
    });
    return { status: 200, body: session };
  });
  return out.body as AttendanceSession;
}

const sessionRow = (r: {
  id: Id; sectionId: Id; branchId: Id; academicYearId: Id; date: Date | string; period: number;
  takenBy: Id; takenAt: Date | string; updatedBy: Id | null; updatedAt: Date | string | null;
}): AttendanceSession => ({
  id: r.id,
  sectionId: r.sectionId,
  branchId: r.branchId,
  academicYearId: r.academicYearId,
  date: day(r.date),
  period: r.period,
  takenBy: r.takenBy,
  takenAt: ts(r.takenAt),
  updatedBy: r.updatedBy,
  updatedAt: tsN(r.updatedAt),
});

async function sessionOf(q: Db | Tx, sectionId: Id, date: IsoDate): Promise<AttendanceSession | null> {
  const r = await q.selectFrom("attendanceSessions").selectAll()
    .where("sectionId", "=", sectionId).where("date", "=", sql<Date>`${date}::date`).where("period", "=", 0).executeTakeFirst();
  return r ? sessionRow(r) : null;
}

async function countsIn(q: Tx, sessionId: Id): Promise<AttendanceCounts> {
  const { rows } = await sql<CountRow>`select ${COUNTS} from attendance_records r where r.session_id = ${sessionId}`.execute(q);
  return countsOf(rows[0]!);
}
