/**
 * Transfer, withdrawal and re-enrollment on the server (docs/server/
 * 04-transactions.md §9): an enrollment is closed and another opened, nothing
 * is deleted, each in one transaction under the client's `Idempotency-Key`.
 * Money follows the family account (DEC-024): a transfer keeps the old
 * charges; a withdrawal follows the school's policy (DEC-027).
 *
 * Lock order: the families involved, then the student (serializes every
 * change of one student's placement), then the active enrollment.
 */
import { sql } from "kysely";
import { addDays } from "@/shared/dates";
import { conflict, forbidden, notFound, validation } from "@/shared/errors";
import { buildSettlement, withdrawalReasonText } from "@/shared/lifecycle";
import { isModuleEnabled } from "@/shared/modules";
import { allows, can } from "@/shared/permissions";
import { genderPlacementProblem } from "@/shared/placement";
import {
  ReenrollStudentInput,
  TransferStudentInput,
  WithdrawStudentInput,
  type Enrollment,
  type Id,
  type IsoDate,
  type SettlementPreview,
} from "@/shared/schemas";
import type { Db, Tx } from "../../db";
import { listAccess, requireModule, requirePermission } from "../access";
import { writeAudit } from "../audit";
import { branchCurrencyOf, familyLedger, familyOfGuardian, financePolicyOf } from "../fees/common";
import { applyWithdrawalWaiver, creditOf, settleStudentYear, studentYearCharges } from "../fees/settle";
import { runIdempotent } from "../idempotency";
import { day, parse, type Ctx } from "../setup/common";
import { enrollmentOf, sectionInfos, todayFor } from "./common";

type Q = Db | Tx;

const NO_OPEN = "لا يوجد قيد فعّال للطالب في هذا العام الدراسي";

async function openEnrollment(q: Q, studentId: Id, academicYearId: Id, lock = false): Promise<Enrollment> {
  let query = q
    .selectFrom("enrollments")
    .selectAll()
    .where("studentId", "=", studentId)
    .where("academicYearId", "=", academicYearId)
    .where("status", "=", "active");
  if (lock) query = query.forUpdate();
  const row = await query.executeTakeFirst();
  if (!row) throw conflict(NO_OPEN);
  return enrollmentOf(row);
}

/**
 * The placement a request is about, for the permission check before the
 * transaction: the open one, else the last of that year. It must not require an
 * open one: a replayed withdrawal finds its enrollment already closed and has
 * to reach the stored answer of its key.
 */
async function placementOf(q: Q, studentId: Id, academicYearId: Id): Promise<Enrollment> {
  const row = await q
    .selectFrom("enrollments")
    .selectAll()
    .where("studentId", "=", studentId)
    .where("academicYearId", "=", academicYearId)
    .orderBy(sql`status = 'active'`, "desc")
    .orderBy("startDate", "desc")
    .limit(1)
    .executeTakeFirst();
  if (!row) throw conflict(NO_OPEN);
  return enrollmentOf(row);
}

/** One lifecycle change at a time per student. */
async function lockStudent(tx: Tx, studentId: Id) {
  const s = await tx.selectFrom("students").selectAll().where("id", "=", studentId).forUpdate().executeTakeFirst();
  if (!s) throw notFound("الطالب");
  return s;
}

/** Year open, branch active and the gender rule kept (capacity only warns). */
async function placeableSection(q: Q, sectionId: Id, studentId: Id, lock = false) {
  const section = (await sectionInfos(q, [sectionId], lock)).get(sectionId);
  if (!section || section.archivedAt) throw notFound("الشعبة");
  if (section.yearArchived) throw conflict("العام الدراسي مؤرشف: لا يمكن التسجيل فيه");
  if (!section.branchActive) throw conflict("الفرع غير متاح للتسجيل");
  const student = await q.selectFrom("students").select(["id", "gender", "status"]).where("id", "=", studentId).executeTakeFirst();
  if (!student) throw notFound("الطالب");
  const problem = genderPlacementProblem(student.gender as "male" | "female", section, section.genderPolicy);
  if (problem) throw validation(problem);
  return { section, student };
}

async function insertEnrollment(
  tx: Tx,
  ctx: Ctx,
  studentId: Id,
  section: { id: Id; branchId: Id; academicYearId: Id },
  startDate: IsoDate,
): Promise<Enrollment> {
  const row = await tx
    .insertInto("enrollments")
    .values({
      studentId,
      academicYearId: section.academicYearId,
      sectionId: section.id,
      branchId: section.branchId,
      status: "active",
      startDate,
      createdBy: ctx.actor.userId,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  return enrollmentOf(row);
}

async function closeEnrollment(
  tx: Tx,
  ctx: Ctx,
  enrollment: Enrollment,
  status: "transferred" | "withdrawn",
  endDate: IsoDate,
  reason: string,
): Promise<Enrollment> {
  if (endDate < enrollment.startDate) throw validation("التاريخ قبل بداية التسجيل؛ اختر تاريخاً بعده");
  const row = await tx
    .updateTable("enrollments")
    .set({ status, endDate, endReason: reason, updatedAt: ctx.now })
    .where("id", "=", enrollment.id)
    .where("status", "=", "active")
    .returningAll()
    .executeTakeFirst();
  if (!row) throw conflict(NO_OPEN);
  return enrollmentOf(row);
}

/* ---------- preview ---------- */

export type PreviewParams = {
  studentId: Id;
  academicYearId: Id;
  kind: "transfer" | "withdraw";
  date: IsoDate;
  targetBranchId: Id | null;
};

const canWaiveIn = (ctx: Ctx, branchId: Id) =>
  isModuleEnabled(ctx.modules, "fees") && can(ctx.actor.grants, "cancel", "fees", { branchId });

export async function previewSettlement(ctx: Ctx, p: PreviewParams): Promise<SettlementPreview> {
  requireModule(ctx.modules, "fees");
  const db = ctx.db;
  const enr = await openEnrollment(db, p.studentId, p.academicYearId);
  requirePermission(ctx.actor, "view", "fees", { branchId: enr.branchId, sectionId: enr.sectionId });
  const charges = await studentYearCharges(db, p.studentId, p.academicYearId);
  const familyIds = [...new Set(charges.map((c) => c.familyAccountId))];
  const ledgers = await Promise.all(familyIds.map((id) => familyLedger(ctx, db, id)));
  const payer = await db.selectFrom("studentGuardians").select("guardianId").where("studentId", "=", p.studentId).where("isPayer", "=", true).executeTakeFirst();
  const family = payer ? await familyOfGuardian(db, payer.guardianId) : undefined;
  const policy = await financePolicyOf(db);
  return buildSettlement({
    enrollmentId: enr.id,
    endDate: p.kind === "transfer" ? addDays(p.date, -1) : p.date,
    charges,
    adjustments: ledgers.flatMap((l) => l.adjustments),
    allocations: ledgers.flatMap((l) => l.allocations),
    familyAccountId: family?.id ?? null,
    withdrawalPolicy: policy.withdrawalPolicy,
    refundPolicy: policy.refundPolicy,
    canWaive: canWaiveIn(ctx, enr.branchId),
    credit: family ? await creditOf(db, ctx, family.id) : new Map(),
    sourceCurrency: await branchCurrencyOf(db, enr.branchId),
    targetCurrency:
      p.kind === "transfer" && p.targetBranchId ? await branchCurrencyOf(db, p.targetBranchId) : null,
  });
}

/* ---------- transfer ---------- */

export async function transfer(ctx: Ctx, key: string, studentId: Id, academicYearId: Id, raw: unknown): Promise<Enrollment> {
  const input = parse(TransferStudentInput, raw);
  const old = await placementOf(ctx.db, studentId, academicYearId);
  const to = (await sectionInfos(ctx.db, [input.toSectionId], false)).get(input.toSectionId);
  if (!to) throw notFound("الشعبة");
  // Both ends: a branch-restricted user cannot move a student out of (or into) a branch they do not manage.
  requirePermission(ctx.actor, "update", "enrollments", { branchId: old.branchId, sectionId: old.sectionId });
  requirePermission(ctx.actor, "update", "enrollments", { branchId: to.branchId, sectionId: to.id });

  const out = await runIdempotent(
    ctx.db,
    { userId: ctx.actor.userId, key, route: "POST /students/transfer", body: { studentId, academicYearId, input }, now: ctx.now },
    async (tx) => {
      await lockStudent(tx, studentId);
      const current = await openEnrollment(tx, studentId, academicYearId, true);
      // The placement may have changed while this request waited.
      requirePermission(ctx.actor, "update", "enrollments", { branchId: current.branchId, sectionId: current.sectionId });
      const { section } = await placeableSection(tx, input.toSectionId, studentId, true);
      if (section.academicYearId !== academicYearId) throw validation("النقل داخل العام الدراسي نفسه فقط");
      if (section.id === current.sectionId) throw validation("الطالب في هذه الشعبة بالفعل");
      if (input.date <= current.startDate) throw validation("تاريخ النقل يجب أن يكون بعد بداية التسجيل الحالي");
      if (input.date > (await todayFor(tx, ctx.now, current.branchId))) throw validation("لا يكون تاريخ النقل بعد اليوم");
      const closed = await closeEnrollment(tx, ctx, current, "transferred", addDays(input.date, -1), input.reason);
      const opened = await insertEnrollment(tx, ctx, studentId, section, input.date);
      await writeAudit(tx, {
        actorId: ctx.actor.userId,
        action: "enrollment.transfer",
        entityType: "enrollment",
        entityId: current.id,
        branchId: current.branchId,
        before: current,
        after: { ...closed, newEnrollmentId: opened.id, toBranchId: opened.branchId, toSectionId: opened.sectionId },
        reason: input.reason,
        requestId: ctx.requestId,
      });
      return { status: 201, body: opened };
    },
  );
  return out.body as Enrollment;
}

/* ---------- withdrawal ---------- */

export async function withdraw(ctx: Ctx, key: string, studentId: Id, academicYearId: Id, raw: unknown): Promise<Enrollment> {
  const input = parse(WithdrawStudentInput, raw);
  const open = await placementOf(ctx.db, studentId, academicYearId);
  const target = { branchId: open.branchId, sectionId: open.sectionId };
  requirePermission(ctx.actor, "update", "enrollments", target);
  requirePermission(ctx.actor, "update", "students", target);

  const out = await runIdempotent(
    ctx.db,
    { userId: ctx.actor.userId, key, route: "POST /students/withdraw", body: { studentId, academicYearId, input }, now: ctx.now },
    async (tx) => {
      // Every family that holds a charge of the child this year (more than one after a payer change).
      await sql`select id from family_accounts where id in
        (select family_account_id from charges where student_id = ${studentId} and academic_year_id = ${academicYearId})
        order by id for update`.execute(tx);
      const student = await lockStudent(tx, studentId);
      const current = await openEnrollment(tx, studentId, academicYearId, true);
      requirePermission(ctx.actor, "update", "enrollments", { branchId: current.branchId, sectionId: current.sectionId });
      if (input.date < current.startDate) throw validation("تاريخ الانسحاب قبل بداية التسجيل؛ اختر تاريخاً بعده");
      if (input.date > (await todayFor(tx, ctx.now, current.branchId))) throw validation("لا يكون تاريخ الانسحاب بعد اليوم");
      const reason = withdrawalReasonText(input.reasonCode, input.reasonText);
      const closed = await closeEnrollment(tx, ctx, current, "withdrawn", input.date, reason);
      await tx.updateTable("students").set({ status: "withdrawn", updatedAt: ctx.now }).where("id", "=", studentId).execute();
      // keep_full: the remaining stays family debt. waive_unpaid: an automatic waiver for the
      // unpaid part, by whoever may (otherwise the accountant applies it later).
      const policy = await financePolicyOf(tx);
      const waiveNow = policy.withdrawalPolicy === "waive_unpaid" && canWaiveIn(ctx, current.branchId);
      const { waived } = waiveNow ? await applyWithdrawalWaiver(tx, ctx, current) : { waived: [] };
      if (waived.length > 0) await settleStudentYear(tx, ctx, studentId, academicYearId);
      await writeAudit(tx, {
        actorId: ctx.actor.userId,
        action: "enrollment.withdraw",
        entityType: "enrollment",
        entityId: current.id,
        branchId: current.branchId,
        before: { ...current, studentStatus: student.status },
        after: { ...closed, studentStatus: "withdrawn", withdrawalPolicy: policy.withdrawalPolicy, waived },
        reason,
        requestId: ctx.requestId,
      });
      return { status: 200, body: closed };
    },
  );
  return out.body as Enrollment;
}

/* ---------- re-enrollment ---------- */

export async function reenroll(ctx: Ctx, key: string, studentId: Id, raw: unknown): Promise<Enrollment> {
  const input = parse(ReenrollStudentInput, raw);
  const wanted = (await sectionInfos(ctx.db, [input.sectionId], false)).get(input.sectionId);
  if (!wanted) throw notFound("الشعبة");
  const target = { branchId: wanted.branchId, sectionId: wanted.id };
  requirePermission(ctx.actor, "create", "enrollments", target);
  requirePermission(ctx.actor, "update", "students", target);
  const known = await ctx.db.selectFrom("students").select("id").where("id", "=", studentId).executeTakeFirst();
  if (!known) throw notFound("الطالب");
  // Only a student the caller can already see (any of their enrollments).
  const f = listAccess(ctx.actor, "view", "students");
  const places = await ctx.db.selectFrom("enrollments").select(["branchId", "sectionId"]).where("studentId", "=", studentId).execute();
  if (!places.some((e) => allows(f, e))) throw forbidden();

  const out = await runIdempotent(
    ctx.db,
    { userId: ctx.actor.userId, key, route: "POST /students/reenroll", body: { studentId, input }, now: ctx.now },
    async (tx) => {
      await lockStudent(tx, studentId);
      const { section, student } = await placeableSection(tx, input.sectionId, studentId, true);
      if (student.status !== "withdrawn") throw conflict("إعادة التسجيل للطالب المنسحب فقط");
      const sameYear = await tx
        .selectFrom("enrollments")
        .select(["status", "endDate"])
        .where("studentId", "=", studentId)
        .where("academicYearId", "=", section.academicYearId)
        .execute();
      if (sameYear.some((e) => e.status === "active")) throw conflict("للطالب قيد فعّال في هذا العام");
      const lastEnd = sameYear.flatMap((e) => (e.endDate === null ? [] : [day(e.endDate)])).sort().at(-1);
      if (lastEnd && input.startDate <= lastEnd) throw validation("تاريخ إعادة التسجيل يجب أن يكون بعد تاريخ الانسحاب");
      const opened = await insertEnrollment(tx, ctx, studentId, section, input.startDate);
      await tx.updateTable("students").set({ status: "active", updatedAt: ctx.now }).where("id", "=", studentId).execute();
      await writeAudit(tx, {
        actorId: ctx.actor.userId,
        action: "enrollment.reenroll",
        entityType: "enrollment",
        entityId: opened.id,
        branchId: opened.branchId,
        before: { studentStatus: student.status },
        after: { ...opened, studentStatus: "active" },
        reason: input.reason || null,
        requestId: ctx.requestId,
      });
      return { status: 201, body: opened };
    },
  );
  return out.body as Enrollment;
}
