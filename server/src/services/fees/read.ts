/**
 * The finance screens' reads (docs/server/02-api.md §7.7;
 * the receipts themselves are in ../payments). Rows are loaded here, figures come from the shared
 * functions the mock uses, so both answer alike. Aggregated reads run in one
 * REPEATABLE READ snapshot (04-transactions §0.1).
 */
import { sql } from "kysely";
import { notFound } from "@/shared/errors";
import { familyStanding, yearNetPaid } from "@/shared/finance";
import {
  chargeView,
  discountAlertViews,
  familyLog,
  familySchedules,
  familySearch,
  feesDraft,
  byChargeOrder,
  matchesFamilyFilter,
  NEW_STUDENT_ID,
  newStudentRank,
  sharesOf,
} from "@/shared/familyReadModels";
import { withoutGuardianIdentity } from "@/shared/identity";
import { isModuleEnabled } from "@/shared/modules";
import { monthBounds, monthDue, monthRow, sortMonthRows } from "@/shared/monthCollection";
import { allows, can, type AccessFilter } from "@/shared/permissions";
import type {
  ChargeView,
  DiscountPreset,
  FamilyChild,
  FamilyDetail,
  FamilyListItem,
  FamilyFilter,
  Id,
  IsoDate,
  MonthCollection,
  MonthCollectionRow,
  StudentAccount,
  StudentFeesDraft,
} from "@/shared/schemas";
import type { Db, Tx } from "../../db";
import { listAccess } from "../access";
import { writeAudit } from "../audit";
import { runIdempotent } from "../idempotency";
import { familyPayments } from "../payments/common";
import { day, type Ctx } from "../setup/common";
import { todayFor } from "../students/common";
import {
  adjustmentOf,
  branchCurrencyOf,
  chargeOf,
  feeItemOf,
  financePolicyOf,
  mayGrantDiscount,
  presetOf,
  siblingRanksOf,
} from "./common";
import { scheduleStartOf } from "./family";
import {
  familyAlerts,
  ledgerOfLoaded,
  loadFamilies,
  mayOnFamily,
  sees,
  summariesOf,
  type LoadedFamily,
} from "./families";
import { priceListOf } from "./settings";

/** The query of the collection list (`FamilyListParams` in the web contracts). */
export type FamilyListParams = {
  academicYearId: Id;
  branchId: Id | null;
  search?: string;
  filter?: FamilyFilter;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
};

export type RegistrationFeesParams = {
  sectionId: Id;
  payerGuardianId: Id | null;
  birthDate: IsoDate | null;
};

const snapshot = <T>(ctx: Ctx, fn: (tx: Tx) => Promise<T>): Promise<T> =>
  ctx.db.transaction().setIsolationLevel("repeatable read").setAccessMode("read only").execute(fn);

async function feeItemNames(q: Db | Tx): Promise<Map<Id, string>> {
  return new Map((await q.selectFrom("feeItems").select(["id", "name"]).execute()).map((f) => [f.id, f.name]));
}

const viewsOf = (f: LoadedFamily, names: Map<Id, string>, charges: LoadedFamily["charges"]): ChargeView[] =>
  charges.map((c) => chargeView(c, f.adjustments, f.money.allocations, c.feeItemId ? (names.get(c.feeItemId) ?? null) : null, f.kidIds));

async function presetNames(q: Db | Tx): Promise<Map<Id, string>> {
  return new Map((await q.selectFrom("discountPresets").select(["id", "name"]).execute()).map((p) => [p.id, p.name]));
}

async function studentNames(q: Db | Tx, ids: Id[]): Promise<Map<Id, string>> {
  if (ids.length === 0) return new Map();
  const r = await q.selectFrom("students").select(["id", "fullName"]).where("id", "in", ids).execute();
  return new Map(r.map((s) => [s.id, s.fullName ?? ""]));
}

/** The payer's family, when the caller may `view` fees in one of its branches; else not found (02-api §4). */
export async function reachableFamily(q: Db | Tx, id: Id, f: AccessFilter): Promise<LoadedFamily> {
  const [family] = await loadFamilies(q, [id]);
  if (!family || !sees(f, family)) throw notFound("ولي الأمر وأبناؤه");
  return family;
}

/* ---------- the collection list ---------- */

type ListFilterParams = Omit<FamilyListParams, "filter" | "sortBy" | "sortDir" | "page" | "pageSize">;

/** Families with a child the caller may see in the year, before the status filter. */
async function familyRows(ctx: Ctx, tx: Tx, params: ListFilterParams): Promise<FamilyListItem[]> {
  const f = listAccess(ctx.actor, "view", "fees");
  const asOf = await todayFor(tx, ctx.now, params.branchId);
  const yearId = params.academicYearId;
  const search = params.search?.trim() ?? "";
  const inYear = await sql<{ id: Id }>`
    select fa.id from family_accounts fa
    where exists (select 1 from student_guardians sg join enrollments e on e.student_id = sg.student_id
                  where sg.guardian_id = fa.guardian_id and sg.is_payer and e.academic_year_id = ${yearId})
       or exists (select 1 from charges c where c.family_account_id = fa.id and c.academic_year_id = ${yearId})`.execute(tx);
  const families = await loadFamilies(tx, inYear.rows.map((r) => r.id));

  const kidIds = [...new Set(families.flatMap((x) => [...x.kidIds]))];
  const students = kidIds.length
    ? (await tx.selectFrom("students").select(["id", "fullName", "studentNumber", "birthDate"]).where("id", "in", kidIds).orderBy("birthDate").orderBy("id").execute()).map(
        (s) => ({ id: s.id, fullName: s.fullName ?? "", studentNumber: s.studentNumber, birthDate: day(s.birthDate) }),
      )
    : [];
  const others = search && kidIds.length
    ? await tx
        .selectFrom("studentGuardians as l")
        .innerJoin("guardians as g", "g.id", "l.guardianId")
        .select(["l.studentId", "l.guardianId", "l.relation", "g.fullName", "g.phone", "g.altPhone"])
        .where("l.studentId", "in", kidIds)
        .orderBy("l.createdAt")
        .orderBy("l.id")
        .execute()
    : [];

  const rows: FamilyListItem[] = [];
  for (const x of families) {
    if (!sees(f, x)) continue;
    const yearKids = x.enrollments.filter((e) => e.academicYearId === yearId);
    const yearCharges = x.charges.filter((c) => c.academicYearId === yearId);
    if (params.branchId !== null && !yearKids.some((e) => e.branchId === params.branchId) && !yearCharges.some((c) => c.branchId === params.branchId))
      continue;
    const yearKidIds = new Set(yearKids.map((e) => e.studentId));
    const children = students.filter((s) => yearKidIds.has(s.id)).map((s) => ({ id: s.id, fullName: s.fullName }));
    const { hit, matchedVia } = familySearch(
      search,
      x.guardian,
      students.filter((s) => x.kidIds.has(s.id)),
      others
        .filter((o) => x.kidIds.has(o.studentId) && o.guardianId !== x.guardian.id)
        .map((o) => ({ fullName: o.fullName, phone: o.phone, altPhone: o.altPhone, relation: o.relation as never })),
    );
    if (!hit) continue;
    const summaries = summariesOf(x, asOf, yearId);
    rows.push({
      familyAccountId: x.account.id,
      guardianId: x.guardian.id,
      guardianName: x.guardian.fullName,
      guardianPhone: x.guardian.phone,
      childrenCount: children.length,
      children,
      matchedVia,
      summaries,
      standing: familyStanding(summaries),
      hasSchedule: summaries.some((s) => s.hasSchedule),
      lastPaymentOn: x.money.payments.map((p) => p.receivedOn).sort().at(-1) ?? null,
    });
  }
  return rows;
}

const total = (r: FamilyListItem, key: "remainingMinor" | "overdueMinor") => r.summaries.reduce((s, x) => s + x[key], 0);

export async function listFamilies(ctx: Ctx, params: FamilyListParams) {
  const rows = (await snapshot(ctx, (tx) => familyRows(ctx, tx, params))).filter((r) => matchesFamilyFilter(r, params.filter));
  const sortBy = params.sortBy ?? "guardianName";
  const dir = params.sortDir === "desc" ? -1 : 1;
  const compare: Record<string, (a: FamilyListItem, b: FamilyListItem) => number> = {
    guardianName: (a, b) => a.guardianName.localeCompare(b.guardianName, "ar"),
    remaining: (a, b) => total(a, "remainingMinor") - total(b, "remainingMinor"),
    overdue: (a, b) => total(a, "overdueMinor") - total(b, "overdueMinor"),
  };
  const by = compare[sortBy] ?? compare.guardianName!;
  rows.sort((a, b) => dir * by(a, b));
  const pageSize = params.pageSize ?? 20;
  const page = params.page ?? 1;
  return { items: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page, pageSize };
}

export async function countFamilies(ctx: Ctx, params: ListFilterParams) {
  const rows = await snapshot(ctx, (tx) => familyRows(ctx, tx, params));
  const count = (f: "overdue" | "remaining" | "paid") => rows.filter((r) => matchesFamilyFilter(r, f)).length;
  return { all: rows.length, overdue: count("overdue"), remaining: count("remaining"), paid: count("paid") };
}

/* ---------- «تحصيل الشهر» (DEC-036) ---------- */

export async function monthCollection(ctx: Ctx, params: { branchId: Id | null; academicYearId: Id }): Promise<MonthCollection> {
  const f = listAccess(ctx.actor, "view", "fees");
  return snapshot(ctx, async (tx) => {
    const asOf = await todayFor(tx, ctx.now, params.branchId);
    const { from, to } = monthBounds(asOf);
    const withDates = await sql<{ id: Id }>`
      select distinct s.family_account_id as id from payment_schedules s
      where s.academic_year_id = ${params.academicYearId}
        and exists (select 1 from payment_schedule_lines l where l.schedule_id = s.id)`.execute(tx);
    const families = await loadFamilies(tx, withDates.rows.map((r) => r.id));
    const ids = families.map((x) => x.account.id);
    const reminders = ids.length
      ? await sql<{ entityId: Id; at: Date; name: string | null }>`
          select distinct on (a.entity_id) a.entity_id as "entityId", a.at, u.full_name as name
          from audit_logs a left join users u on u.id = a.actor_id
          where a.action = 'family.remind' and a.entity_id = any(${ids}::uuid[])
          order by a.entity_id, a.at desc, a.id`.execute(tx)
      : { rows: [] };
    const lastOf = new Map(reminders.rows.map((r) => [r.entityId, r]));

    const rows: MonthCollectionRow[] = [];
    for (const x of families) {
      if (!sees(f, x)) continue;
      if (params.branchId !== null && !x.branches.has(params.branchId)) continue;
      const childrenCount = x.enrollments.filter((e) => e.academicYearId === params.academicYearId && e.status === "active").length;
      const last = lastOf.get(x.account.id);
      for (const schedule of x.schedules) {
        if (schedule.academicYearId !== params.academicYearId || schedule.lines.length === 0) continue;
        const { netMinor, paidMinor } = yearNetPaid(ledgerOfLoaded(x), params.academicYearId, schedule.currency, asOf);
        const row = monthRow({
          familyAccountId: x.account.id,
          currency: schedule.currency,
          guardianName: x.guardian.fullName,
          guardianPhone: x.guardian.phone,
          childrenCount,
          due: monthDue(schedule.lines, netMinor, paidMinor, asOf),
          lastReminderAt: last ? last.at.toISOString() : null,
          lastReminderByName: last?.name ?? null,
        });
        if (row) rows.push(row);
      }
    }
    return { today: asOf, from, to, rows: sortMonthRows(rows) };
  });
}

/** The collector pressed «تذكير»: one row in the operations log, once per key. */
export async function recordReminder(ctx: Ctx, key: string, familyId: Id): Promise<{ at: string }> {
  const family = await reachableFamily(ctx.db, familyId, listAccess(ctx.actor, "view", "fees"));
  const out = await runIdempotent(
    ctx.db,
    { userId: ctx.actor.userId, key, route: "POST /families/:id/reminders", body: { familyId }, now: ctx.now },
    async (tx) => {
      const branchId = [...family.branches].sort()[0] ?? null;
      await writeAudit(tx, {
        actorId: ctx.actor.userId,
        action: "family.remind",
        entityType: "family_account",
        entityId: familyId,
        branchId,
        after: { channel: "whatsapp" },
        requestId: ctx.requestId,
        at: ctx.now,
      });
      return { status: 201, body: { at: ctx.now.toISOString() } };
    },
  );
  return out.body as { at: string };
}

/** Old /guardians links: the accounts a guardian leads to (their own or their children's payers'). */
export async function familyOfGuardianLinks(ctx: Ctx, guardianId: Id) {
  const f = listAccess(ctx.actor, "view", "fees");
  const r = await sql<{ id: Id }>`
    select fa.id from family_accounts fa
    where fa.guardian_id = ${guardianId}
       or fa.guardian_id in (select p.guardian_id from student_guardians l
                             join student_guardians p on p.student_id = l.student_id and p.is_payer
                             where l.guardian_id = ${guardianId})
    order by (fa.guardian_id = ${guardianId}) desc, fa.created_at, fa.id`.execute(ctx.db);
  const families = await loadFamilies(ctx.db, r.rows.map((x) => x.id));
  const byId = new Map(families.map((x) => [x.account.id, x]));
  return r.rows.flatMap(({ id }) => {
    const x = byId.get(id);
    return x && sees(f, x) ? [{ familyAccountId: x.account.id, guardianName: x.guardian.fullName }] : [];
  });
}

/* ---------- the family page ---------- */

export async function getFamily(ctx: Ctx, id: Id, academicYearId: Id): Promise<FamilyDetail> {
  const view = listAccess(ctx.actor, "view", "fees");
  const studentsView = listAccess(ctx.actor, "view", "students");
  return snapshot(ctx, async (tx) => {
    const family = await reachableFamily(tx, id, view);
    const grants = ctx.actor.grants;
    const asOf = await todayFor(tx, ctx.now, null);
    const yearCharges = family.charges.filter((c) => c.academicYearId === academicYearId).sort(byChargeOrder);

    // Children: the payer's students with an enrollment this year (or a
    // charge on this account), only those the caller may see.
    const childIds = [...new Set([...family.kidIds, ...yearCharges.flatMap((c) => (c.studentId ? [c.studentId] : []))])];
    const students = childIds.length
      ? await tx.selectFrom("students").selectAll().where("id", "in", childIds).execute()
      : [];
    const enrollments = childIds.length
      ? await sql<{ studentId: Id; academicYearId: Id; branchId: Id; sectionId: Id; status: string; startDate: Date | string; branchName: string; gradeName: string; sectionName: string }>`
          select e.student_id as "studentId", e.academic_year_id as "academicYearId", e.branch_id as "branchId",
            e.section_id as "sectionId", e.status, e.start_date as "startDate",
            b.name as "branchName", g.name as "gradeName", s.name as "sectionName"
          from enrollments e join sections s on s.id = e.section_id join grades g on g.id = s.grade_id
          join branches b on b.id = e.branch_id
          where e.student_id = any(${childIds}::uuid[])`.execute(tx)
      : { rows: [] };
    const names = await feeItemNames(tx);
    const children: FamilyChild[] = [];
    for (const sid of childIds) {
      const st = students.find((s) => s.id === sid);
      if (!st) continue;
      const own = enrollments.rows.filter((e) => e.studentId === sid);
      const enr = own
        .filter((e) => e.academicYearId === academicYearId)
        .sort((a, b) => Number(b.status === "active") - Number(a.status === "active") || day(b.startDate).localeCompare(day(a.startDate)))[0];
      const charges = yearCharges.filter((c) => c.studentId === sid);
      if (!enr && charges.length === 0) continue;
      if (!own.some((e) => allows(studentsView, { branchId: e.branchId, sectionId: e.sectionId }))) continue;
      const views = viewsOf(family, names, charges);
      children.push({
        id: st.id,
        studentNumber: st.studentNumber,
        fullName: st.fullName ?? "",
        status: st.status as FamilyChild["status"],
        birthDate: day(st.birthDate),
        branchName: enr?.branchName ?? null,
        gradeName: enr?.gradeName ?? null,
        sectionName: enr?.sectionName ?? null,
        enrollmentStatus: (enr?.status ?? null) as FamilyChild["enrollmentStatus"],
        shares: sharesOf(views),
        charges: views,
      });
    }
    children.sort((a, b) => a.birthDate.localeCompare(b.birthDate) || a.id.localeCompare(b.id));

    const summaries = summariesOf(family, asOf, academicYearId);
    const branches = [...family.branches];
    const payMay = (action: "create" | "cancel" | "refund") => branches.some((branchId) => can(grants, action, "payments", { branchId }));
    const branchMay = (action: "view" | "update", resource: "guardians" | "student_identity") =>
      branches.some((branchId) => can(grants, action, resource, { branchId }));
    const identityShown = isModuleEnabled([...ctx.modules], "identity") && branchMay("view", "student_identity");

    const others = new Map<Id, FamilyDetail["otherGuardians"][number]>();
    if (branchMay("view", "guardians") && children.length > 0) {
      const links = await tx
        .selectFrom("studentGuardians as l")
        .innerJoin("guardians as g", "g.id", "l.guardianId")
        .select(["l.studentId", "l.relation", "g.id as guardianId", "g.fullName", "g.phone"])
        .where("l.studentId", "in", children.map((c) => c.id))
        .where("l.guardianId", "!=", family.account.guardianId)
        .orderBy("l.createdAt")
        .orderBy("l.id")
        .execute();
      for (const c of children)
        for (const l of links.filter((x) => x.studentId === c.id)) {
          const row = others.get(l.guardianId) ?? {
            guardianId: l.guardianId,
            fullName: l.fullName,
            phone: l.phone,
            relation: l.relation as FamilyDetail["otherGuardians"][number]["relation"],
            childNames: [],
          };
          row.childNames.push(c.fullName);
          others.set(l.guardianId, row);
        }
    }

    const payments = await familyPayments(tx, family.account.id);
    const policy = await financePolicyOf(tx);
    const alerts = (await familyAlerts(tx, family.account.id, family.account.guardianId, academicYearId)).filter((a) =>
      children.some((c) => c.id === a.studentId),
    );
    const presets = await presetNames(tx);
    const childName = new Map(children.map((c) => [c.id, c.fullName]));
    const studentName = (sid: Id | null) => (sid ? (students.find((s) => s.id === sid)?.fullName ?? null) : null);

    return {
      account: family.account,
      guardian: identityShown ? family.guardian : withoutGuardianIdentity(family.guardian),
      asOf,
      academicYearId,
      children,
      openingBalances: viewsOf(family, names, yearCharges.filter((c) => c.kind === "opening_balance")),
      summaries,
      standing: familyStanding(summaries),
      schedules: familySchedules(ledgerOfLoaded(family), family.schedules, academicYearId, asOf),
      payments,
      log: familyLog(
        family.charges,
        family.adjustments,
        payments.map((p) => ({ ...p.payment, amountMinor: p.amountMinor })),
        studentName,
      ),
      can: {
        grantDiscount: mayOnFamily(grants, "update", family) && (await mayGrantDiscount(tx, ctx)),
        cancelCharge: mayOnFamily(grants, "cancel", family),
        editSchedule: mayOnFamily(grants, "update", family),
        openingBalance: mayOnFamily(grants, "update", family) && policy.allowOpeningBalance,
        receivePayment: payMay("create"),
        cancelPayment: payMay("cancel"),
        refundPayment: payMay("refund") && policy.refundPolicy === "manual",
      },
      refundPolicy: policy.refundPolicy,
      siblingOrderBy: policy.siblingOrderBy,
      otherGuardians: [...others.values()],
      canEditGuardian: branchMay("update", "guardians"),
      discountAlerts: discountAlertViews(alerts, (sid) => childName.get(sid) ?? "", (pid) => presets.get(pid) ?? ""),
    };
  });
}

/* ---------- a student's account ---------- */

export async function getStudentAccount(ctx: Ctx, studentId: Id, academicYearId: Id): Promise<StudentAccount> {
  const view = listAccess(ctx.actor, "view", "fees");
  return snapshot(ctx, async (tx) => {
    const enrollments = await tx.selectFrom("enrollments").select(["branchId", "status", "startDate"]).where("studentId", "=", studentId).execute();
    if (!enrollments.some((e) => allows(view, { branchId: e.branchId }))) throw notFound("الطالب");
    const current = [...enrollments].sort(
      (a, b) => Number(b.status === "active") - Number(a.status === "active") || day(b.startDate).localeCompare(day(a.startDate)),
    )[0];
    const asOf = await todayFor(tx, ctx.now, current?.branchId ?? null);
    const payer = await tx
      .selectFrom("studentGuardians as l")
      .innerJoin("guardians as g", "g.id", "l.guardianId")
      .select(["l.guardianId", "g.fullName"])
      .where("l.studentId", "=", studentId)
      .where("l.isPayer", "=", true)
      .executeTakeFirst();
    const own = payer
      ? await tx.selectFrom("familyAccounts").select("id").where("guardianId", "=", payer.guardianId).executeTakeFirst()
      : undefined;
    // The student's charges, wherever they are (a payer change leaves the paid
    // part in the old account).
    const accounts = await sql<{ id: Id }>`
      select distinct family_account_id as id from charges
      where student_id = ${studentId} and academic_year_id = ${academicYearId}`.execute(tx);
    const families = await loadFamilies(tx, [...new Set([...accounts.rows.map((r) => r.id), ...(own ? [own.id] : [])])]);
    const names = await feeItemNames(tx);
    const views = families
      .flatMap((x) => viewsOf(x, names, x.charges.filter((c) => c.studentId === studentId && c.academicYearId === academicYearId)))
      .sort((a, b) => byChargeOrder(a.charge, b.charge));
    const family = families.find((x) => x.account.id === own?.id);
    return {
      studentId,
      familyAccountId: family?.account.id ?? null,
      guardianName: payer?.fullName ?? null,
      asOf,
      shares: sharesOf(views),
      charges: views,
      standing: family ? familyStanding(summariesOf(family, asOf, academicYearId)) : "none",
    };
  });
}

/* ---------- the fees step ---------- */

type DraftParams = {
  academicYearId: Id;
  branchId: Id;
  sectionId: Id;
  studentId: Id | null;
  enrollmentId: Id | null;
  payerId: Id | null;
  newChild: { birthDate: IsoDate | null } | null;
};

async function draftOf(ctx: Ctx, tx: Tx, p: DraftParams): Promise<StudentFeesDraft> {
  const today = await todayFor(tx, ctx.now, p.branchId);
  const section = await tx.selectFrom("sections").select("gradeId").where("id", "=", p.sectionId).executeTakeFirst();
  const currency = await branchCurrencyOf(tx, p.branchId);
  const policy = await financePolicyOf(tx);
  const family = p.payerId
    ? await tx.selectFrom("familyAccounts").select(["id", "guardianId"]).where("guardianId", "=", p.payerId).executeTakeFirst()
    : undefined;
  const [loaded] = family ? await loadFamilies(tx, [family.id]) : [];
  const current = p.studentId
    ? (await tx.selectFrom("charges").selectAll()
        .where("studentId", "=", p.studentId)
        .where("academicYearId", "=", p.academicYearId)
        .where("currency", "=", currency)
        .where("kind", "=", "fee")
        .where("lifecycle", "=", "active")
        .orderBy("createdAt").orderBy("id")
        .execute()
      )
    : [];
  const charges = current.map(chargeOf);
  const adjustments = charges.length
    ? (await tx.selectFrom("chargeAdjustments").selectAll().where("chargeId", "in", charges.map((c) => c.id)).orderBy("createdAt").orderBy("id").execute()).map(adjustmentOf)
    : [];

  const selfId = p.studentId ?? NEW_STUDENT_ID;
  const siblings = (family ? await siblingRanksOf(tx, family.guardianId, p.academicYearId) : []).filter((r) => r.studentId !== selfId);
  const self = p.studentId
    ? await sql<{ studentNumber: string; birthDate: Date | string; first: Date | string | null }>`
        select s.student_number as "studentNumber", s.birth_date as "birthDate",
          (select min(e.start_date) from enrollments e where e.student_id = s.id) as first
        from students s where s.id = ${p.studentId}`.execute(tx)
    : null;
  const own = self?.rows[0];
  siblings.push(
    own
      ? { studentId: selfId, studentNumber: own.studentNumber, birthDate: day(own.birthDate), firstEnrolledOn: own.first ? day(own.first) : today }
      : newStudentRank(p.newChild?.birthDate ?? null),
  );

  const alerts = family ? (await familyAlerts(tx, family.id, family.guardianId, p.academicYearId)).filter((a) => a.studentId !== selfId) : [];
  const presets: DiscountPreset[] = (await tx.selectFrom("discountPresets").selectAll().orderBy("createdAt").orderBy("id").execute()).map(presetOf);
  const dismissed = p.studentId
    ? await tx.selectFrom("discountSuggestionDismissals").select("presetId")
        .where("studentId", "=", p.studentId).where("academicYearId", "=", p.academicYearId).execute()
    : [];
  const names = await studentNames(tx, alerts.map((a) => a.studentId));
  const presetName = new Map(presets.map((x) => [x.id, x.name]));
  const guardian = p.payerId
    ? await tx.selectFrom("guardians").select("fullName").where("id", "=", p.payerId).executeTakeFirst()
    : undefined;
  const schedule = loaded?.schedules.find((s) => s.academicYearId === p.academicYearId && s.currency === currency);

  return feesDraft({
    studentId: p.studentId,
    enrollmentId: p.enrollmentId,
    academicYearId: p.academicYearId,
    currency,
    feeItems: (await tx.selectFrom("feeItems").selectAll().orderBy("createdAt").orderBy("id").execute()).map(feeItemOf),
    prices: (await priceListOf(tx, p.academicYearId, p.branchId)).filter((x) => x.gradeId === section?.gradeId && x.currency === currency),
    current: charges,
    adjustments,
    presets,
    dismissedPresetIds: dismissed.map((d) => d.presetId),
    policy,
    siblings,
    otherAlerts: discountAlertViews(alerts, (id) => names.get(id) ?? "", (id) => presetName.get(id) ?? ""),
    family: loaded ? { id: loaded.account.id, schedule, ...yearNetPaid(ledgerOfLoaded(loaded), p.academicYearId, currency, today) } : null,
    guardianName: guardian?.fullName ?? null,
    today,
    scheduleStart: await scheduleStartOf(tx, p.academicYearId, today),
    canGrantDiscount: can(ctx.actor.grants, "update", "fees", { branchId: p.branchId }) && (await mayGrantDiscount(tx, ctx)),
  });
}

export async function getStudentFeesDraft(ctx: Ctx, studentId: Id, academicYearId: Id): Promise<StudentFeesDraft> {
  const view = listAccess(ctx.actor, "view", "fees");
  return snapshot(ctx, async (tx) => {
    const enr = await tx
      .selectFrom("enrollments")
      .selectAll()
      .where("studentId", "=", studentId)
      .where("academicYearId", "=", academicYearId)
      .orderBy(sql`status = 'active'`, "desc")
      .orderBy("startDate", "desc")
      .executeTakeFirst();
    if (!enr || enr.status !== "active" || !allows(view, { branchId: enr.branchId }))
      throw notFound("تسجيل فعّال للطالب في هذا العام");
    const payer = await tx.selectFrom("studentGuardians").select("guardianId").where("studentId", "=", studentId).where("isPayer", "=", true).executeTakeFirst();
    return draftOf(ctx, tx, {
      academicYearId,
      branchId: enr.branchId,
      sectionId: enr.sectionId,
      studentId,
      enrollmentId: enr.id,
      payerId: payer?.guardianId ?? null,
      newChild: null,
    });
  });
}

export async function previewRegistrationFees(ctx: Ctx, params: RegistrationFeesParams & { academicYearId: Id }): Promise<StudentFeesDraft> {
  const view = listAccess(ctx.actor, "view", "fees");
  return snapshot(ctx, async (tx) => {
    const section = await tx.selectFrom("sections").select(["id", "branchId", "academicYearId"]).where("id", "=", params.sectionId).executeTakeFirst();
    if (!section || section.academicYearId !== params.academicYearId || !allows(view, { branchId: section.branchId }))
      throw notFound("الشعبة");
    return draftOf(ctx, tx, {
      academicYearId: params.academicYearId,
      branchId: section.branchId,
      sectionId: section.id,
      studentId: null,
      enrollmentId: null,
      payerId: params.payerGuardianId,
      newChild: { birthDate: params.birthDate },
    });
  });
}

export async function listDiscountPresets(ctx: Ctx): Promise<DiscountPreset[]> {
  listAccess(ctx.actor, "view", "fees");
  return (await ctx.db.selectFrom("discountPresets").selectAll().where("archivedAt", "is", null).orderBy("createdAt").orderBy("id").execute()).map(presetOf);
}
