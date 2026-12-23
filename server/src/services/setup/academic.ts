/**
 * Years, stages, grades and sections (docs/server/02-api.md §7.3). The rules
 * are the mock's (src/mocks/ops/setup.ts) on PostgreSQL: one transaction per
 * write with its AuditLog row, an advisory lock where several rows must change
 * together (the single current year, the stage/grade numbering), and the
 * "used rows are not deleted" rules read the tables that exist so far.
 */
import { sql } from "kysely";
import { nextSectionNames, yearInputSchema } from "@/shared/academicSetup";
import { yearCode, yearCodeLocked } from "@/shared/receiptNumber";
import { SAUDI_STRUCTURE } from "@/shared/academicTemplate";
import { conflict, notFound, validation } from "@/shared/errors";
import { sectionGenderProblem } from "@/shared/placement";
import {
  AddSectionsInput as AddSectionsSchema,
  CopySectionsInput as CopySectionsSchema,
  GradeInput as GradeSchema,
  SectionInput as SectionSchema,
  StageInput as StageSchema,
  UpdateSectionInput as UpdateSectionSchema,
  type AcademicYear,
  type AcademicYearInput,
  type AddSectionsInput,
  type CopySectionsInput,
  type Grade,
  type GradeInput,
  type Paginated,
  type Section,
  type SectionInput,
  type SectionListItem,
  type Stage,
  type StageAdminItem,
  type StageInput,
  type Term,
  type UpdateSectionInput,
} from "@/shared/schemas";
import type { Db, Tx } from "../../db";
import { inTransaction } from "../../db/transaction";
import { listAccess, requirePermission, requireRow, scopeCondition } from "../access";
import { writeAudit } from "../audit";
import { paginate } from "../paging";
import { blankToNull, day, firstIssue, lockSetup, parse, ts, tsN, whenTables, type Ctx } from "./common";

/* ---------- row mapping ---------- */

type Stamped = { createdAt: Date | string; updatedAt: Date | string; createdBy: string };
const stamp = (r: Stamped) => ({ createdAt: ts(r.createdAt), updatedAt: ts(r.updatedAt), createdBy: r.createdBy });

const yearOf = (
  r: Stamped & {
    id: string;
    name: string;
    startDate: Date | string;
    endDate: Date | string;
    isCurrent: boolean;
    archivedAt: Date | string | null;
  },
): AcademicYear => ({
  id: r.id,
  name: r.name,
  startDate: day(r.startDate),
  endDate: day(r.endDate),
  isCurrent: r.isCurrent,
  ...stamp(r),
  archivedAt: tsN(r.archivedAt),
});

const termOf = (
  r: Stamped & {
    id: string;
    academicYearId: string;
    name: string;
    order: number;
    startDate: Date | string;
    endDate: Date | string;
  },
): Term => ({
  id: r.id,
  academicYearId: r.academicYearId,
  name: r.name,
  order: r.order,
  startDate: day(r.startDate),
  endDate: day(r.endDate),
  ...stamp(r),
});

const stageOf = (
  r: Stamped & { id: string; name: string; order: number; archivedAt: Date | string | null },
): Stage => ({
  id: r.id,
  name: r.name,
  order: r.order,
  ...stamp(r),
  archivedAt: tsN(r.archivedAt),
});

const gradeOf = (
  r: Stamped & { id: string; stageId: string; name: string; order: number; archivedAt: Date | string | null },
): Grade => ({
  id: r.id,
  stageId: r.stageId,
  name: r.name,
  order: r.order,
  ...stamp(r),
  archivedAt: tsN(r.archivedAt),
});

type SectionRow = Stamped & {
  id: string;
  branchId: string;
  academicYearId: string;
  gradeId: string;
  name: string;
  capacity: number | null;
  gender: string;
  homeroomEmployeeId: string | null;
  room: string | null;
  archivedAt: Date | string | null;
};
const sectionOf = (r: SectionRow): Section => ({
  id: r.id,
  branchId: r.branchId,
  academicYearId: r.academicYearId,
  gradeId: r.gradeId,
  name: r.name,
  capacity: r.capacity,
  gender: r.gender as Section["gender"],
  homeroomEmployeeId: r.homeroomEmployeeId,
  room: r.room,
  ...stamp(r),
  archivedAt: tsN(r.archivedAt),
});

/* ---------- reads ---------- */

export async function listYears(db: Db): Promise<AcademicYear[]> {
  const rows = await db.selectFrom("academicYears").selectAll().orderBy("startDate", "desc").orderBy("id").execute();
  return rows.map(yearOf);
}

export async function listTerms(db: Db): Promise<Term[]> {
  const rows = await db.selectFrom("terms").selectAll().orderBy("academicYearId").orderBy("order").execute();
  return rows.map(termOf);
}

export async function listStages(db: Db): Promise<Stage[]> {
  const rows = await db
    .selectFrom("stages")
    .selectAll()
    .where("archivedAt", "is", null)
    .orderBy("order")
    .orderBy("id")
    .execute();
  return rows.map(stageOf);
}

export async function listGrades(db: Db): Promise<Grade[]> {
  const rows = await db
    .selectFrom("grades")
    .selectAll()
    .where("archivedAt", "is", null)
    .orderBy("order")
    .orderBy("id")
    .execute();
  return rows.map(gradeOf);
}

/** The section list's query (the client's `SectionListParams`; the server never imports the app). */
export type SectionListParams = {
  academicYearId: string;
  branchId?: string | null;
  gradeId?: string;
  page?: number;
  pageSize?: number;
  search?: string;
  sortBy?: string;
  sortDir?: "asc" | "desc";
};

const SECTION_SORTS = {
  name: "s.name",
  grade: "gradeKey",
  activeCount: "activeCount",
} as const;

type SectionListRow = SectionRow & {
  gradeName: string;
  stageName: string;
  stageOrder: number;
  gradeOrder: number;
  branchName: string;
  activeCount: number;
};

export async function listSections(ctx: Ctx, params: SectionListParams): Promise<Paginated<SectionListItem>> {
  const f = listAccess(ctx.actor, "view", "academic");
  const enrollments = await whenTables(ctx.db, ["enrollments"], async () => true, false);
  const active = enrollments
    ? sql<number>`(select count(*) from enrollments e where e.section_id = s.id and e.status = 'active')::int`
    : sql<number>`0`;
  let q = ctx.db
    .selectFrom("sections as s")
    .innerJoin("grades as g", "g.id", "s.gradeId")
    .innerJoin("stages as st", "st.id", "g.stageId")
    .innerJoin("branches as b", "b.id", "s.branchId")
    .selectAll("s")
    .select([
      "g.name as gradeName",
      "st.name as stageName",
      "st.order as stageOrder",
      "g.order as gradeOrder",
      "b.name as branchName",
      active.as("activeCount"),
      sql<string>`lpad(g.order::text, 6, '0') || '|' || s.name`.as("gradeKey"),
    ])
    .where("s.academicYearId", "=", params.academicYearId)
    .where("s.archivedAt", "is", null)
    .where(scopeCondition(f, { branch: "s.branch_id", section: "s.id" }));
  if (params.branchId) q = q.where("s.branchId", "=", params.branchId);
  if (params.gradeId) q = q.where("s.gradeId", "=", params.gradeId);
  const needle = params.search?.trim();
  if (needle) {
    const like = `%${needle.replace(/[\\%_]/g, "\\$&")}%`;
    q = q.where((eb) => eb.or([eb("s.name", "ilike", like), eb("g.name", "ilike", like), eb("s.room", "ilike", like)]));
  }
  const page = await paginate(q, { sortBy: "grade", ...params }, {
    sorts: SECTION_SORTS,
    defaultSort: "grade",
    idColumn: "s.id",
  });
  const items = (page.items as unknown as SectionListRow[]).map(
    (r): SectionListItem => ({
      ...sectionOf(r),
      gradeName: r.gradeName,
      stageName: r.stageName,
      stageOrder: r.stageOrder,
      gradeOrder: r.gradeOrder,
      branchName: r.branchName,
      homeroomName: null,
      activeCount: r.activeCount,
    }),
  );
  return { ...page, items };
}

/* ---------- years ---------- */

const audit = (tx: Tx, ctx: Ctx, e: Omit<Parameters<typeof writeAudit>[1], "actorId" | "requestId">) =>
  writeAudit(tx, { actorId: ctx.actor.userId, requestId: ctx.requestId, ...e });

async function parseYear(tx: Tx, input: AcademicYearInput, ownId: string | null): Promise<AcademicYearInput> {
  const others = (await tx.selectFrom("academicYears").selectAll().execute())
    .filter((y) => y.id !== ownId)
    .map((y) => ({ name: y.name, startDate: day(y.startDate), endDate: day(y.endDate) }));
  const parsed = yearInputSchema(others).safeParse(input);
  if (!parsed.success) throw validation(firstIssue(parsed.error));
  return parsed.data;
}

async function writeTerms(tx: Tx, ctx: Ctx, yearId: string, input: AcademicYearInput): Promise<void> {
  await tx.deleteFrom("terms").where("academicYearId", "=", yearId).execute();
  const sorted = [...input.terms].sort((a, b) => a.startDate.localeCompare(b.startDate));
  for (const [i, t] of sorted.entries())
    await tx
      .insertInto("terms")
      .values({
        academicYearId: yearId,
        name: t.name.trim(),
        order: i + 1,
        startDate: t.startDate,
        endDate: t.endDate,
        createdBy: ctx.actor.userId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      .execute();
}

async function requireYear(tx: Tx, id: string, forUpdate = false) {
  const q = tx.selectFrom("academicYears").selectAll().where("id", "=", id);
  const y = await (forUpdate ? q.forUpdate() : q).executeTakeFirst();
  if (!y) throw notFound("العام الدراسي");
  return y;
}

export async function createYear(ctx: Ctx, raw: AcademicYearInput): Promise<AcademicYear> {
  requirePermission(ctx.actor, "create", "academic", { branchId: null });
  return inTransaction(ctx.db, async (tx) => {
    await lockSetup(tx, "years");
    const input = await parseYear(tx, raw, null);
    const hasCurrent = await tx.selectFrom("academicYears").select("id").where("isCurrent", "=", true).executeTakeFirst();
    const row = await tx
      .insertInto("academicYears")
      .values({
        name: input.name.trim(),
        startDate: input.startDate,
        endDate: input.endDate,
        // The first year of a school is its current year.
        isCurrent: !hasCurrent,
        createdBy: ctx.actor.userId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await writeTerms(tx, ctx, row.id, input);
    await audit(tx, ctx, {
      action: "year.create",
      entityType: "academic_year",
      entityId: row.id,
      branchId: null,
      after: { name: row.name, startDate: day(row.startDate), endDate: day(row.endDate), terms: input.terms.length },
    });
    return yearOf(row);
  });
}

export async function updateYear(ctx: Ctx, id: string, raw: AcademicYearInput): Promise<AcademicYear> {
  requirePermission(ctx.actor, "update", "academic", { branchId: null });
  return inTransaction(ctx.db, async (tx) => {
    await lockSetup(tx, "years");
    const year = await requireYear(tx, id, true);
    if (year.archivedAt !== null) throw conflict("العام الدراسي مؤرشف: للقراءة فقط");
    const input = await parseYear(tx, raw, id);
    const before = { name: year.name, startDate: day(year.startDate), endDate: day(year.endDate) };
    // Read after the year's own lock: a receipt being approved holds the year (payments/receive.ts).
    if (yearCode(input) !== yearCode(before)) {
      const issued = await tx.selectFrom("receiptCounters").select("lastValue")
        .where("academicYearId", "=", id).where("lastValue", ">", 0).limit(1).executeTakeFirst();
      if (issued) throw conflict(yearCodeLocked(before));
    }
    const row = await tx
      .updateTable("academicYears")
      .set({ name: input.name.trim(), startDate: input.startDate, endDate: input.endDate, updatedAt: ctx.now })
      .where("id", "=", id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await writeTerms(tx, ctx, id, input);
    await audit(tx, ctx, {
      action: "year.update",
      entityType: "academic_year",
      entityId: id,
      branchId: null,
      before,
      after: { name: row.name, startDate: day(row.startDate), endDate: day(row.endDate), terms: input.terms.length },
    });
    return yearOf(row);
  });
}

/** Exactly one year is current: the previous one is cleared in the same step. */
export async function setCurrentYear(ctx: Ctx, id: string): Promise<AcademicYear> {
  requirePermission(ctx.actor, "update", "academic", { branchId: null });
  return inTransaction(ctx.db, async (tx) => {
    await lockSetup(tx, "years");
    const year = await requireYear(tx, id, true);
    if (year.archivedAt !== null) throw conflict("لا يصير العام المؤرشف عاماً حالياً");
    const previous = await tx.selectFrom("academicYears").selectAll().where("isCurrent", "=", true).executeTakeFirst();
    if (previous?.id === id) return yearOf(year);
    if (previous)
      await tx
        .updateTable("academicYears")
        .set({ isCurrent: false, updatedAt: ctx.now })
        .where("id", "=", previous.id)
        .execute();
    const row = await tx
      .updateTable("academicYears")
      .set({ isCurrent: true, updatedAt: ctx.now })
      .where("id", "=", id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await audit(tx, ctx, {
      action: "year.set_current",
      entityType: "academic_year",
      entityId: id,
      branchId: null,
      before: { current: previous?.name ?? null },
      after: { current: row.name },
    });
    return yearOf(row);
  });
}

export async function archiveYear(ctx: Ctx, id: string): Promise<AcademicYear> {
  requirePermission(ctx.actor, "update", "academic", { branchId: null });
  return inTransaction(ctx.db, async (tx) => {
    await lockSetup(tx, "years");
    const year = await requireYear(tx, id, true);
    if (year.archivedAt !== null) throw conflict("العام مؤرشف أصلاً");
    if (year.isCurrent) throw conflict("لا يُؤرشف العام الحالي: عيّن عاماً آخر حالياً أولاً");
    const row = await tx
      .updateTable("academicYears")
      .set({ archivedAt: ctx.now, updatedAt: ctx.now })
      .where("id", "=", id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await audit(tx, ctx, {
      action: "year.archive",
      entityType: "academic_year",
      entityId: id,
      branchId: null,
      after: { name: row.name },
    });
    return yearOf(row);
  });
}

/* ---------- stages and grades ---------- */

const liveStages = (tx: Tx) =>
  tx.selectFrom("stages").selectAll().where("archivedAt", "is", null).orderBy("order").orderBy("id").execute();
const liveGradesOf = (tx: Tx, stageId: string) =>
  tx
    .selectFrom("grades")
    .selectAll()
    .where("stageId", "=", stageId)
    .where("archivedAt", "is", null)
    .orderBy("order")
    .orderBy("id")
    .execute();

/**
 * Stages 1..n and grades numbered across the whole structure, so reports
 * can sort by grade without looking at the stage.
 */
async function renumber(tx: Tx, ctx: Ctx): Promise<void> {
  let g = 0;
  for (const [i, s] of (await liveStages(tx)).entries()) {
    if (s.order !== i + 1)
      await tx.updateTable("stages").set({ order: i + 1, updatedAt: ctx.now }).where("id", "=", s.id).execute();
    for (const grade of await liveGradesOf(tx, s.id)) {
      g += 1;
      if (grade.order !== g)
        await tx.updateTable("grades").set({ order: g, updatedAt: ctx.now }).where("id", "=", grade.id).execute();
    }
  }
}

export async function structure(ctx: Ctx): Promise<StageAdminItem[]> {
  requirePermission(ctx.actor, "view", "academic");
  const db = ctx.db;
  const stages = await db
    .selectFrom("stages")
    .selectAll()
    .where("archivedAt", "is", null)
    .orderBy("order")
    .orderBy("id")
    .execute();
  const grades = await db
    .selectFrom("grades")
    .selectAll()
    .where("archivedAt", "is", null)
    .orderBy("order")
    .orderBy("id")
    .execute();
  const sections = await db
    .selectFrom("sections")
    .select(["gradeId", sql<string>`count(*)`.as("n")])
    .groupBy("gradeId")
    .execute();
  const prices = await whenTables(
    db,
    ["price_list_entries"],
    async () =>
      (
        await sql<{ gradeId: string; n: string }>`select grade_id as "gradeId", count(*) as n from price_list_entries group by grade_id`.execute(
          db,
        )
      ).rows,
    [] as { gradeId: string; n: string }[],
  );
  const count = (rows: { gradeId: string; n: string }[], id: string) =>
    Number(rows.find((r) => r.gradeId === id)?.n ?? 0);
  return stages.map((s) => ({
    ...stageOf(s),
    grades: grades
      .filter((g) => g.stageId === s.id)
      .map((g) => ({ ...gradeOf(g), sectionCount: count(sections, g.id), priceCount: count(prices, g.id) })),
  }));
}

const sameName = (a: string, b: string) => a.trim() === b.trim();

async function requireStage(tx: Tx, id: string) {
  const s = await tx
    .selectFrom("stages")
    .selectAll()
    .where("id", "=", id)
    .where("archivedAt", "is", null)
    .executeTakeFirst();
  if (!s) throw notFound("المرحلة");
  return s;
}
async function requireGrade(tx: Tx, id: string) {
  const g = await tx
    .selectFrom("grades")
    .selectAll()
    .where("id", "=", id)
    .where("archivedAt", "is", null)
    .executeTakeFirst();
  if (!g) throw notFound("الصف");
  return g;
}

function structureWrite<T>(ctx: Ctx, action: "create" | "update", fn: (tx: Tx) => Promise<T>): Promise<T> {
  requirePermission(ctx.actor, action, "academic", { branchId: null });
  return inTransaction(ctx.db, async (tx) => {
    await lockSetup(tx, "structure");
    return fn(tx);
  });
}

export const createStage = (ctx: Ctx, raw: StageInput): Promise<Stage> =>
  structureWrite(ctx, "create", async (tx) => {
    const input = parse(StageSchema, raw);
    const live = await liveStages(tx);
    if (live.some((s) => sameName(s.name, input.name))) throw validation("يوجد مرحلة بهذا الاسم");
    const row = await tx
      .insertInto("stages")
      .values({
        name: input.name.trim(),
        order: live.length + 1,
        createdBy: ctx.actor.userId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await audit(tx, ctx, {
      action: "stage.create",
      entityType: "stage",
      entityId: row.id,
      branchId: null,
      after: { name: row.name },
    });
    return stageOf(row);
  });

export const renameStage = (ctx: Ctx, id: string, raw: StageInput): Promise<Stage> =>
  structureWrite(ctx, "update", async (tx) => {
    const input = parse(StageSchema, raw);
    const stage = await requireStage(tx, id);
    if ((await liveStages(tx)).some((s) => s.id !== id && sameName(s.name, input.name)))
      throw validation("يوجد مرحلة بهذا الاسم");
    const row = await tx
      .updateTable("stages")
      .set({ name: input.name.trim(), updatedAt: ctx.now })
      .where("id", "=", id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await audit(tx, ctx, {
      action: "stage.rename",
      entityType: "stage",
      entityId: id,
      branchId: null,
      before: { name: stage.name },
      after: { name: row.name },
    });
    return stageOf(row);
  });

/** Swaps the order of two neighbours; false when there is no neighbour that way. */
async function swapOrder(
  tx: Tx,
  ctx: Ctx,
  table: "stages" | "grades",
  list: { id: string; order: number }[],
  id: string,
  dir: "up" | "down",
): Promise<boolean> {
  const i = list.findIndex((x) => x.id === id);
  const item = list[i];
  const other = list[dir === "up" ? i - 1 : i + 1];
  if (!item || !other) return false;
  await tx.updateTable(table).set({ order: other.order, updatedAt: ctx.now }).where("id", "=", item.id).execute();
  await tx.updateTable(table).set({ order: item.order, updatedAt: ctx.now }).where("id", "=", other.id).execute();
  return true;
}

export const moveStage = (ctx: Ctx, id: string, dir: "up" | "down"): Promise<void> =>
  structureWrite(ctx, "update", async (tx) => {
    await requireStage(tx, id);
    if (!(await swapOrder(tx, ctx, "stages", await liveStages(tx), id, dir))) return;
    await renumber(tx, ctx);
    await audit(tx, ctx, {
      action: "stage.reorder",
      entityType: "stage",
      entityId: id,
      branchId: null,
      after: { direction: dir },
    });
  });

export const deleteStage = (ctx: Ctx, id: string): Promise<void> =>
  structureWrite(ctx, "update", async (tx) => {
    const stage = await requireStage(tx, id);
    const grades = await tx.selectFrom("grades").select("id").where("stageId", "=", id).limit(1).execute();
    if (grades.length > 0) throw conflict("المرحلة فيها صفوف: لا تُحذف. أرشفها بدلاً من ذلك");
    await tx.deleteFrom("stages").where("id", "=", id).execute();
    await renumber(tx, ctx);
    await audit(tx, ctx, {
      action: "stage.delete",
      entityType: "stage",
      entityId: id,
      branchId: null,
      before: { name: stage.name },
    });
  });

/** Archives the stage and its grades: they stay in old records, not in new work. */
export const archiveStage = (ctx: Ctx, id: string): Promise<void> =>
  structureWrite(ctx, "update", async (tx) => {
    const stage = await requireStage(tx, id);
    await tx
      .updateTable("grades")
      .set({ archivedAt: ctx.now, updatedAt: ctx.now })
      .where("stageId", "=", id)
      .where("archivedAt", "is", null)
      .execute();
    await tx.updateTable("stages").set({ archivedAt: ctx.now, updatedAt: ctx.now }).where("id", "=", id).execute();
    await renumber(tx, ctx);
    await audit(tx, ctx, {
      action: "stage.archive",
      entityType: "stage",
      entityId: id,
      branchId: null,
      after: { name: stage.name },
    });
  });

export const createGrade = (ctx: Ctx, raw: GradeInput): Promise<Grade> =>
  structureWrite(ctx, "create", async (tx) => {
    const input = parse(GradeSchema, raw);
    await requireStage(tx, input.stageId);
    if ((await liveGradesOf(tx, input.stageId)).some((g) => sameName(g.name, input.name)))
      throw validation("يوجد صف بهذا الاسم في المرحلة");
    const row = await tx
      .insertInto("grades")
      // Last in its stage; the numbering below puts it at its place in the whole structure.
      .values({
        stageId: input.stageId,
        name: input.name.trim(),
        order: 32767,
        createdBy: ctx.actor.userId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await renumber(tx, ctx);
    await audit(tx, ctx, {
      action: "grade.create",
      entityType: "grade",
      entityId: row.id,
      branchId: null,
      after: { name: row.name },
    });
    return gradeOf(await tx.selectFrom("grades").selectAll().where("id", "=", row.id).executeTakeFirstOrThrow());
  });

export const renameGrade = (ctx: Ctx, id: string, raw: { name: string }): Promise<Grade> =>
  structureWrite(ctx, "update", async (tx) => {
    const input = parse(StageSchema, raw);
    const grade = await requireGrade(tx, id);
    if ((await liveGradesOf(tx, grade.stageId)).some((g) => g.id !== id && sameName(g.name, input.name)))
      throw validation("يوجد صف بهذا الاسم في المرحلة");
    const row = await tx
      .updateTable("grades")
      .set({ name: input.name.trim(), updatedAt: ctx.now })
      .where("id", "=", id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await audit(tx, ctx, {
      action: "grade.rename",
      entityType: "grade",
      entityId: id,
      branchId: null,
      before: { name: grade.name },
      after: { name: row.name },
    });
    return gradeOf(row);
  });

export const moveGrade = (ctx: Ctx, id: string, dir: "up" | "down"): Promise<void> =>
  structureWrite(ctx, "update", async (tx) => {
    const grade = await requireGrade(tx, id);
    if (!(await swapOrder(tx, ctx, "grades", await liveGradesOf(tx, grade.stageId), id, dir))) return;
    await renumber(tx, ctx);
    await audit(tx, ctx, {
      action: "grade.reorder",
      entityType: "grade",
      entityId: id,
      branchId: null,
      after: { direction: dir },
    });
  });

export const deleteGrade = (ctx: Ctx, id: string): Promise<void> =>
  structureWrite(ctx, "update", async (tx) => {
    const grade = await requireGrade(tx, id);
    const sections = await tx.selectFrom("sections").select("id").where("gradeId", "=", id).limit(1).execute();
    const prices = await whenTables(
      tx,
      ["price_list_entries"],
      async () =>
        (await sql<{ e: boolean }>`select exists(select 1 from price_list_entries where grade_id = ${id}) as e`.execute(tx))
          .rows[0]?.e === true,
      false,
    );
    if (sections.length > 0 || prices)
      throw conflict("الصف مستخدم في شعب أو أسعار الصفوف: لا يُحذف. أرشفه بدلاً من ذلك");
    await tx.deleteFrom("grades").where("id", "=", id).execute();
    await renumber(tx, ctx);
    await audit(tx, ctx, {
      action: "grade.delete",
      entityType: "grade",
      entityId: id,
      branchId: null,
      before: { name: grade.name },
    });
  });

export const archiveGrade = (ctx: Ctx, id: string): Promise<void> =>
  structureWrite(ctx, "update", async (tx) => {
    const grade = await requireGrade(tx, id);
    await tx.updateTable("grades").set({ archivedAt: ctx.now, updatedAt: ctx.now }).where("id", "=", id).execute();
    await renumber(tx, ctx);
    await audit(tx, ctx, {
      action: "grade.archive",
      entityType: "grade",
      entityId: id,
      branchId: null,
      after: { name: grade.name },
    });
  });

/** Fills an empty structure with the usual Saudi stages and grades. */
export async function applyStructureTemplate(ctx: Ctx): Promise<StageAdminItem[]> {
  await structureWrite(ctx, "create", async (tx) => {
    const any =
      (await tx.selectFrom("stages").select("id").limit(1).execute()).length > 0 ||
      (await tx.selectFrom("grades").select("id").limit(1).execute()).length > 0;
    if (any) throw conflict("الهيكل غير فارغ: القالب يُنشأ على هيكل فارغ فقط");
    let grades = 0;
    let firstStage: string | null = null;
    for (const [si, s] of SAUDI_STRUCTURE.entries()) {
      const stage = await tx
        .insertInto("stages")
        .values({ name: s.name, order: si + 1, createdBy: ctx.actor.userId, createdAt: ctx.now, updatedAt: ctx.now })
        .returning("id")
        .executeTakeFirstOrThrow();
      firstStage ??= stage.id;
      for (const name of s.grades) {
        grades += 1;
        await tx
          .insertInto("grades")
          .values({
            stageId: stage.id,
            name,
            order: grades,
            createdBy: ctx.actor.userId,
            createdAt: ctx.now,
            updatedAt: ctx.now,
          })
          .execute();
      }
    }
    await audit(tx, ctx, {
      action: "structure.template",
      entityType: "stage",
      entityId: firstStage ?? "00000000-0000-0000-0000-000000000000",
      branchId: null,
      after: { stages: SAUDI_STRUCTURE.length, grades },
    });
  });
  return structure(ctx);
}

/* ---------- sections ---------- */

async function requireSectionRow(tx: Tx, ctx: Ctx, id: string) {
  const s = await tx
    .selectFrom("sections")
    .selectAll()
    .where("id", "=", id)
    .where("archivedAt", "is", null)
    .forUpdate()
    .executeTakeFirst();
  // A section of another branch answers not_found, like a missing one (02-api §4).
  requireRow(ctx.actor, "update", "academic", s ? { branchId: s.branchId, sectionId: s.id } : undefined, "الشعبة");
  return s as NonNullable<typeof s>;
}

async function requireWritableYear(tx: Tx, yearId: string) {
  const y = await requireYear(tx, yearId);
  if (y.archivedAt !== null) throw conflict("العام الدراسي مؤرشف: لا يمكن تعديل شعبه");
  return y;
}

async function requireLiveBranch(tx: Tx, id: string) {
  const b = await tx.selectFrom("branches").selectAll().where("id", "=", id).executeTakeFirst();
  if (!b) throw notFound("الفرع");
  if (b.archivedAt !== null) throw conflict("الفرع مؤرشف");
  return b;
}

async function sectionTaken(
  tx: Tx,
  s: { branchId: string; academicYearId: string; gradeId: string; name: string },
  exceptId: string | null,
): Promise<boolean> {
  const rows = await tx
    .selectFrom("sections")
    .select(["id", "name"])
    .where("branchId", "=", s.branchId)
    .where("academicYearId", "=", s.academicYearId)
    .where("gradeId", "=", s.gradeId)
    .where("archivedAt", "is", null)
    .execute();
  return rows.some((x) => x.id !== exceptId && sameName(x.name, s.name));
}

const activeStudentCount = (tx: Tx, sectionId: string): Promise<number> =>
  whenTables(
    tx,
    ["enrollments"],
    async () =>
      Number(
        (
          await sql<{ n: string }>`select count(*) as n from enrollments where section_id = ${sectionId} and status = 'active'`.execute(
            tx,
          )
        ).rows[0]?.n ?? 0,
      ),
    0,
  );

const hasEnrollments = (tx: Tx, sectionId: string): Promise<boolean> =>
  whenTables(
    tx,
    ["enrollments"],
    async () =>
      (await sql<{ e: boolean }>`select exists(select 1 from enrollments where section_id = ${sectionId}) as e`.execute(tx))
        .rows[0]?.e === true,
    false,
  );

async function createSectionIn(tx: Tx, ctx: Ctx, raw: SectionInput): Promise<Section> {
  const input = parse(SectionSchema, raw);
  await requireWritableYear(tx, input.academicYearId);
  const branch = await requireLiveBranch(tx, input.branchId);
  await requireGrade(tx, input.gradeId);
  const problem = sectionGenderProblem(branch.genderPolicy as never, input.gender);
  if (problem) throw validation(problem);
  if (await sectionTaken(tx, input, null)) throw validation("يوجد شعبة بهذا الاسم لهذا الصف");
  const row = await tx
    .insertInto("sections")
    .values({
      branchId: input.branchId,
      academicYearId: input.academicYearId,
      gradeId: input.gradeId,
      name: input.name.trim(),
      capacity: input.capacity,
      gender: input.gender,
      room: blankToNull(input.room),
      createdBy: ctx.actor.userId,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  await audit(tx, ctx, {
    action: "section.create",
    entityType: "section",
    entityId: row.id,
    branchId: row.branchId,
    after: { name: row.name, gradeId: row.gradeId },
  });
  return sectionOf(row);
}

const branchOfBody = (raw: unknown): string | null => {
  const b = (raw as { branchId?: unknown } | null)?.branchId;
  return typeof b === "string" ? b : null;
};

export async function createSection(ctx: Ctx, raw: SectionInput): Promise<Section> {
  requirePermission(ctx.actor, "create", "academic", { branchId: branchOfBody(raw) });
  return inTransaction(ctx.db, (tx) => createSectionIn(tx, ctx, raw));
}

export async function updateSection(ctx: Ctx, id: string, raw: UpdateSectionInput): Promise<Section> {
  const input = parse(UpdateSectionSchema, raw);
  return inTransaction(ctx.db, async (tx) => {
    const section = await requireSectionRow(tx, ctx, id);
    await requireWritableYear(tx, section.academicYearId);
    const branch = await tx
      .selectFrom("branches")
      .selectAll()
      .where("id", "=", section.branchId)
      .executeTakeFirstOrThrow();
    const problem = sectionGenderProblem(branch.genderPolicy as never, input.gender);
    if (problem) throw validation(problem);
    if (await sectionTaken(tx, { ...section, name: input.name }, id))
      throw validation("يوجد شعبة بهذا الاسم لهذا الصف");
    if (input.gender !== section.gender && input.gender !== "mixed") {
      const wanted = input.gender === "boys" ? "female" : "male";
      const clash = await whenTables(
        tx,
        ["enrollments", "students"],
        async () =>
          Number(
            (
              await sql<{ n: string }>`select count(*) as n from enrollments e join students s on s.id = e.student_id
                where e.section_id = ${id} and e.status = 'active' and s.gender = ${wanted}`.execute(tx)
            ).rows[0]?.n ?? 0,
          ),
        0,
      );
      if (clash > 0) throw conflict(`في الشعبة طلاب من الجنس الآخر (عددهم ${clash}): انقلهم قبل تغيير جنس الشعبة`);
    }
    const before = { name: section.name, capacity: section.capacity, gender: section.gender, room: section.room };
    const row = await tx
      .updateTable("sections")
      .set({
        name: input.name.trim(),
        capacity: input.capacity,
        gender: input.gender,
        room: blankToNull(input.room),
        updatedAt: ctx.now,
      })
      .where("id", "=", id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await audit(tx, ctx, {
      action: "section.update",
      entityType: "section",
      entityId: id,
      branchId: row.branchId,
      before,
      after: { name: row.name, capacity: row.capacity, gender: row.gender, room: row.room },
    });
    return sectionOf(row);
  });
}

export async function addSections(ctx: Ctx, raw: AddSectionsInput): Promise<Section[]> {
  requirePermission(ctx.actor, "create", "academic", { branchId: branchOfBody(raw) });
  const input = parse(AddSectionsSchema, raw);
  return inTransaction(ctx.db, async (tx) => {
    // Two "add N" at once would pick the same names: the second waits for the first.
    await lockSetup(tx, "structure");
    await requireWritableYear(tx, input.academicYearId);
    const branch = await requireLiveBranch(tx, input.branchId);
    await requireGrade(tx, input.gradeId);
    const problem = sectionGenderProblem(branch.genderPolicy as never, input.gender);
    if (problem) throw validation(problem);
    const used = await tx
      .selectFrom("sections")
      .select("name")
      .where("archivedAt", "is", null)
      .where("branchId", "=", input.branchId)
      .where("academicYearId", "=", input.academicYearId)
      .where("gradeId", "=", input.gradeId)
      .execute();
    const names = nextSectionNames(
      used.map((s) => s.name),
      input.count,
    );
    if (names.length < input.count) throw conflict("لا تكفي أسماء الشعب المتتالية: أضف عدداً أقل");
    const out: Section[] = [];
    for (const name of names)
      out.push(
        await createSectionIn(tx, ctx, {
          branchId: input.branchId,
          academicYearId: input.academicYearId,
          gradeId: input.gradeId,
          name,
          capacity: input.capacity,
          gender: input.gender,
          room: null,
        }),
      );
    return out;
  });
}

export async function copySections(
  ctx: Ctx,
  raw: CopySectionsInput,
): Promise<{ created: number; skipped: number }> {
  requirePermission(ctx.actor, "create", "academic", { branchId: branchOfBody(raw) });
  const input = parse(CopySectionsSchema, raw);
  if (input.fromYearId === input.toYearId) throw validation("اختر عاماً مختلفاً للنسخ منه");
  return inTransaction(ctx.db, async (tx) => {
    await lockSetup(tx, "structure");
    await requireYear(tx, input.fromYearId);
    await requireWritableYear(tx, input.toYearId);
    const branch = await requireLiveBranch(tx, input.branchId);
    const existing = await tx
      .selectFrom("sections")
      .select("id")
      .where("archivedAt", "is", null)
      .where("branchId", "=", input.branchId)
      .where("academicYearId", "=", input.toYearId)
      .limit(1)
      .execute();
    if (existing.length > 0) throw conflict("للعام الهدف شعب في هذا الفرع: يُنسخ الهيكل إلى عام فارغ فقط");
    const source = (
      await tx
        .selectFrom("sections")
        .selectAll()
        .where("archivedAt", "is", null)
        .where("branchId", "=", input.branchId)
        .where("academicYearId", "=", input.fromYearId)
        .execute()
    ).sort((a, b) => a.name.localeCompare(b.name, "ar"));
    let created = 0;
    let skipped = 0;
    for (const s of source) {
      const gradeLive = await tx
        .selectFrom("grades")
        .select("id")
        .where("id", "=", s.gradeId)
        .where("archivedAt", "is", null)
        .executeTakeFirst();
      if (!gradeLive || sectionGenderProblem(branch.genderPolicy as never, s.gender as never)) {
        skipped += 1;
        continue;
      }
      await tx
        .insertInto("sections")
        .values({
          branchId: s.branchId,
          academicYearId: input.toYearId,
          gradeId: s.gradeId,
          name: s.name,
          capacity: s.capacity,
          gender: s.gender,
          homeroomEmployeeId: null,
          room: s.room,
          createdBy: ctx.actor.userId,
          createdAt: ctx.now,
          updatedAt: ctx.now,
        })
        .execute();
      created += 1;
    }
    await audit(tx, ctx, {
      action: "section.copy",
      entityType: "section",
      entityId: input.toYearId,
      branchId: input.branchId,
      after: { from: input.fromYearId, to: input.toYearId, created, skipped },
    });
    return { created, skipped };
  });
}

export async function archiveSection(ctx: Ctx, id: string): Promise<Section> {
  return inTransaction(ctx.db, async (tx) => {
    const section = await requireSectionRow(tx, ctx, id);
    await requireWritableYear(tx, section.academicYearId);
    const active = await activeStudentCount(tx, id);
    if (active > 0)
      throw conflict(`في الشعبة طلاب مسجلون (عددهم ${active}): انقلهم أو أنهِ تسجيلاتهم قبل أرشفتها`);
    const row = await tx
      .updateTable("sections")
      .set({ archivedAt: ctx.now, updatedAt: ctx.now })
      .where("id", "=", id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await audit(tx, ctx, {
      action: "section.archive",
      entityType: "section",
      entityId: id,
      branchId: row.branchId,
      after: { name: row.name },
    });
    return sectionOf(row);
  });
}

export async function deleteSection(ctx: Ctx, id: string): Promise<void> {
  return inTransaction(ctx.db, async (tx) => {
    const section = await requireSectionRow(tx, ctx, id);
    await requireWritableYear(tx, section.academicYearId);
    if (await hasEnrollments(tx, id)) throw conflict("للشعبة تسجيلات: لا تُحذف. أرشفها بدلاً من ذلك");
    await tx.deleteFrom("sections").where("id", "=", id).execute();
    await audit(tx, ctx, {
      action: "section.delete",
      entityType: "section",
      entityId: id,
      branchId: section.branchId,
      before: { name: section.name },
    });
  });
}
