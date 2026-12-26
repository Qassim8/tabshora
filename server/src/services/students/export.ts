/**
 * The full students export (§5.4, §13.3; 02-api §7.4): `students:export`, the
 * rows built by the shared `buildExportRows` so a group the caller may not see
 * is never read into the answer. Audited with the groups, the count and the
 * scope, never a value.
 */
import { sql } from "kysely";
import { effectiveTimezone, localDateTime } from "@/shared/dates";
import { familyAccountSummary, familyStanding } from "@/shared/finance";
import { isModuleEnabled } from "@/shared/modules";
import type { ExportGroup, Id, StudentExport } from "@/shared/schemas";
import { buildExportRows, exportFinanceOf, exportGroups, type ExportStudentSource } from "@/shared/studentExport";
import { inTransaction } from "../../db/transaction";
import { listAccess } from "../access";
import { writeAudit } from "../audit";
import { adjustmentOf, chargeOf } from "../fees/common";
import { moneyOfFamilies } from "../fees/money";
import { day, type Ctx } from "../setup/common";
import { guardianOf, identityOf, sensitiveOf, studentOf, todayFor } from "./common";
import { standingCondition, studentsInYear, type StudentFilterParams } from "./read";

export type StudentExportQuery = StudentFilterParams & {
  scope: "filtered" | "all";
  groups: ExportGroup[];
};

type Place = {
  id: Id;
  branchId: Id;
  branchName: string;
  stageName: string;
  gradeName: string;
  sectionName: string;
  startDate: string;
};

const byKey = <T>(rows: readonly T[], key: (r: T) => string) => {
  const out = new Map<string, T[]>();
  for (const r of rows) out.set(key(r), [...(out.get(key(r)) ?? []), r]);
  return out;
};

/** Charges, dates and standing of the families of these students. */
async function familyFigures(ctx: Ctx, studentIds: Id[], academicYearId: Id, branchIds: Id[]) {
  const db = ctx.db;
  const payers = await db
    .selectFrom("studentGuardians as sg")
    .innerJoin("familyAccounts as fa", "fa.guardianId", "sg.guardianId")
    .select(["sg.studentId", "fa.id as familyId"])
    .where("sg.studentId", "in", studentIds)
    .where("sg.isPayer", "=", true)
    .execute();
  const familyIds = [...new Set(payers.map((p) => p.familyId))];
  const charges = familyIds.length
    ? (await db.selectFrom("charges").selectAll().where("familyAccountId", "in", familyIds).orderBy("createdAt").orderBy("id").execute()).map(chargeOf)
    : [];
  // The students' own charges too: a change of payer leaves old ones with another family.
  const own = (
    await db
      .selectFrom("charges")
      .selectAll()
      .where("studentId", "in", studentIds)
      .where("academicYearId", "=", academicYearId)
      .orderBy("createdAt")
      .orderBy("id")
      .execute()
  ).map(chargeOf);
  const chargeIds = [...new Set([...charges, ...own].map((c) => c.id))];
  const adjustments = chargeIds.length
    ? (await db.selectFrom("chargeAdjustments").selectAll().where("chargeId", "in", chargeIds).execute()).map(adjustmentOf)
    : [];
  const allocations = [...(await moneyOfFamilies(db, [...new Set([...familyIds, ...own.map((c) => c.familyAccountId)])])).values()].flatMap((m) => m.allocations);

  const schedules = familyIds.length
    ? await db.selectFrom("paymentSchedules").selectAll().where("familyAccountId", "in", familyIds).execute()
    : [];
  const lines = schedules.length
    ? await db
        .selectFrom("paymentScheduleLines")
        .selectAll()
        .where("scheduleId", "in", schedules.map((s) => s.id))
        .orderBy("dueDate")
        .orderBy("position")
        .execute()
    : [];
  const linesOf = byKey(lines, (l) => l.scheduleId);
  const schedulesOf = byKey(
    schedules.map((s) => ({
      familyId: s.familyAccountId,
      academicYearId: s.academicYearId,
      currency: s.currency.trim(),
      lines: (linesOf.get(s.id) ?? []).map((l) => ({ dueDate: day(l.dueDate), amountMinor: Number(l.amountMinor), label: l.label })),
    })),
    (s) => s.familyId,
  );
  const chargesOfFamily = byKey(charges, (c) => c.familyAccountId);
  const familyOfStudent = new Map(payers.map((p) => [p.studentId, p.familyId]));
  const todays = new Map<Id | null, string>();
  for (const b of [null, ...branchIds]) todays.set(b, await todayFor(db, ctx.now, b));

  const cache = new Map<string, ReturnType<typeof familyAccountSummary>>();
  const summaries = (familyId: Id, asOf: string) => {
    const key = `${familyId}|${asOf}`;
    let hit = cache.get(key);
    if (!hit) {
      const mine = chargesOfFamily.get(familyId) ?? [];
      const ids = new Set(mine.map((c) => c.id));
      hit = familyAccountSummary(
        {
          charges: mine,
          adjustments: adjustments.filter((a) => ids.has(a.chargeId)),
          allocations: allocations.filter((a) => ids.has(a.chargeId)),
          schedules: schedulesOf.get(familyId) ?? [],
        },
        asOf,
        academicYearId,
      );
      cache.set(key, hit);
    }
    return hit;
  };
  return {
    charges: byKey(own, (c) => c.studentId ?? ""),
    adjustments,
    allocations,
    /** The family's figures on the date of the branch (overdue). */
    familyOn: (studentId: Id, branchId: Id | null) => {
      const family = familyOfStudent.get(studentId);
      return family ? summaries(family, todays.get(branchId) ?? todays.get(null)!) : [];
    },
    /** As the list shows it: on the school's date. */
    standingOf: (studentId: Id) => {
      const family = familyOfStudent.get(studentId);
      return family ? familyStanding(summaries(family, todays.get(null)!)) : "none";
    },
  };
}

export async function exportStudents(ctx: Ctx, params: StudentExportQuery): Promise<StudentExport> {
  const f = listAccess(ctx.actor, "export", "students");
  const db = ctx.db;
  const filters: StudentFilterParams =
    params.scope === "filtered" ? params : { branchId: params.branchId, academicYearId: params.academicYearId };
  const { groups, allowedIn } = exportGroups(params.groups, ctx.actor.grants, ctx.modules);
  const has = (g: ExportGroup) => groups.includes(g);

  const places = (
    await sql<Place>`
      select s.id, e.branch_id as "branchId", gr.name as "gradeName", sec.name as "sectionName",
        e.start_date::text as "startDate",
        (select name from branches where id = e.branch_id) as "branchName",
        (select name from stages where id = gr.stage_id) as "stageName"
      ${studentsInYear(f, filters, await standingCondition(ctx, f, filters))}
      order by s.student_number, s.id`.execute(db)
  ).rows;
  const ids = places.map((p) => p.id);

  const students = new Map(
    ids.length ? (await db.selectFrom("students").selectAll().where("id", "in", ids).execute()).map((r) => [r.id, studentOf(r)] as const) : [],
  );
  const links = ids.length
    ? await db.selectFrom("studentGuardians").selectAll().where("studentId", "in", ids).orderBy("createdAt").orderBy("id").execute()
    : [];
  const guardianIds = [...new Set(links.map((l) => l.guardianId))];
  const guardians = new Map(
    guardianIds.length
      ? (await db.selectFrom("guardians").selectAll().where("id", "in", guardianIds).execute()).map((r) => [r.id, guardianOf(r)] as const)
      : [],
  );
  const linksOf = byKey(links, (l) => l.studentId);
  const numberOf = new Map(
    guardianIds.length
      ? (await db.selectFrom("familyAccounts").select(["guardianId", "payerNumber"]).where("guardianId", "in", guardianIds).execute()).map((r) => [r.guardianId, r.payerNumber] as const)
      : [],
  );
  const identities = new Map(
    has("identity") && ids.length
      ? (await db.selectFrom("studentIdentity").selectAll().where("studentId", "in", ids).execute()).map((r) => [r.studentId, identityOf(r)] as const)
      : [],
  );
  const sensitive = new Map(
    has("sensitive") && ids.length
      ? (await db.selectFrom("studentSensitive").selectAll().where("studentId", "in", ids).execute()).map((r) => [r.studentId, sensitiveOf(r)] as const)
      : [],
  );

  const money = has("finance") && ids.length ? await familyFigures(ctx, ids, params.academicYearId, [...new Set(places.map((p) => p.branchId))]) : null;

  const school = await db.selectFrom("schoolSettings").select(["name", "timezone", "referenceCurrency"]).executeTakeFirstOrThrow();
  const branch = params.branchId
    ? await db.selectFrom("branches").select(["name", "timezone", "operatingCurrency"]).where("id", "=", params.branchId).executeTakeFirst()
    : undefined;
  const onlyCurrency = (branch?.operatingCurrency ?? school.referenceCurrency).trim();
  const multiCurrency = isModuleEnabled(ctx.modules, "multi_currency");

  const sources = places.flatMap((p): ExportStudentSource[] => {
    const student = students.get(p.id);
    if (!student) return [];
    return [
      {
        student,
        branchId: p.branchId,
        branchName: p.branchName,
        stageName: p.stageName,
        gradeName: p.gradeName,
        sectionName: p.sectionName,
        enrollmentDate: day(p.startDate),
        links: (linksOf.get(p.id) ?? []).flatMap((l) => {
          const guardian = guardians.get(l.guardianId);
          return guardian
            ? [{ guardian, relation: l.relation as ExportStudentSource["links"][number]["relation"], isPayer: l.isPayer, payerNumber: numberOf.get(l.guardianId) ?? null }]
            : [];
        }),
        identity: identities.get(p.id) ?? null,
        sensitive: sensitive.get(p.id) ?? null,
        finance: () =>
          money
            ? exportFinanceOf({
                charges: money.charges.get(p.id) ?? [],
                adjustments: money.adjustments,
                allocations: money.allocations,
                family: money.familyOn(p.id, p.branchId),
                multiCurrency,
                onlyCurrency,
              })
            : [],
        standing: money ? money.standingOf(p.id) : null,
      },
    ];
  });
  const rows = buildExportRows(sources, groups, allowedIn);

  const year = await db.selectFrom("academicYears").select("name").where("id", "=", params.academicYearId).executeTakeFirst();
  const user = await db.selectFrom("users").select("fullName").where("id", "=", ctx.actor.userId).executeTakeFirstOrThrow();
  const currencies = rows.usedCurrencies.length
    ? await db.selectFrom("currencies").select(["code", "decimals"]).where("code", "in", rows.usedCurrencies).execute()
    : [];
  const zone = effectiveTimezone({ timezone: school.timezone }, branch ? { timezone: branch.timezone } : undefined);

  await inTransaction(db, (tx) =>
    writeAudit(tx, {
      actorId: ctx.actor.userId,
      action: "student.export",
      entityType: "student",
      entityId: ctx.actor.userId,
      branchId: params.branchId ?? null,
      // What and how many, never the values (DEC-012, DEC-015).
      after: {
        groups,
        count: rows.students.length,
        guardianRows: rows.guardians.length,
        scope: params.scope,
        filters:
          params.scope === "filtered"
            ? {
                search: params.search ?? null,
                stageId: params.stageId ?? null,
                gradeId: params.gradeId ?? null,
                sectionId: params.sectionId ?? null,
                gender: params.gender ?? null,
                status: params.status ?? null,
                standing: params.standing ?? null,
              }
            : null,
      },
      requestId: ctx.requestId,
    }),
  );

  return {
    meta: {
      schoolName: school.name,
      branchName: branch?.name ?? null,
      yearName: year?.name ?? "",
      generatedAt: ctx.now.toISOString(),
      generatedLocal: localDateTime(zone, ctx.now),
      userName: user.fullName,
    },
    groups,
    currencies: rows.usedCurrencies.map((code) => ({
      code,
      decimals: currencies.find((c) => c.code.trim() === code)?.decimals ?? 2,
    })),
    students: rows.students,
    guardians: rows.guardians,
  };
}
