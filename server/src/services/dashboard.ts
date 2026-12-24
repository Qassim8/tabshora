/**
 * The figures of «الرئيسية» (docs/server/02-api.md §7.12, DEC-051). SQL picks
 * and adds up the rows; what they mean is in `shared/dashboard.ts`, the same
 * for the mock.
 */
import { sql, type SqlBool } from "kysely";
import { HOME_ACTIVITY, moneyFigures, studentFigures } from "@/shared/dashboard";
import { forbidden, notFound } from "@/shared/errors";
import { monthsEndingAt } from "@/shared/journal";
import { accessFilter, isEmpty, type AccessFilter } from "@/shared/permissions";
import { arrearsAt, dueInPeriod, OVERSIGHT_ACTIONS, reportPeriod } from "@/shared/reports";
import type {
  ActivityDashboard, CashMovement, Gender, Id, IsoDate, MoneyDashboard, ScheduleLine, StudentsDashboard,
} from "@/shared/schemas";
import type { Tx } from "../db";
import { listAccess, scopeCondition } from "./access";
import { snapshot } from "./cash/read";
import { day, ts, type Ctx } from "./setup/common";
import { todayFor } from "./students/common";

const branchIs = (column: string, branchId: Id | null) =>
  branchId ? sql<SqlBool>`${sql.ref(column)} = ${branchId}` : sql<SqlBool>`true`;

/** `GET /dashboard/money`: the branches in use, as the reports count them. */
export function moneyDashboard(ctx: Ctx, { branchId }: { branchId: Id | null }): Promise<MoneyDashboard> {
  const f = listAccess(ctx.actor, "view", "reports");
  return snapshot(ctx, async (tx) => {
    const today = await todayFor(tx, ctx.now, branchId);
    const branches = await sql<{ id: Id; currency: string }>`
      select b.id, coalesce(b.operating_currency, s.reference_currency) as currency from branches b cross join school_settings s
      where b.archived_at is null and ${scopeCondition(f, { branch: "b.id" })} and ${branchIs("b.id", branchId)}`.execute(tx);
    const ids = branches.rows.map((b) => b.id);
    // One row a day, kind, method and category, no older than the chart's first month.
    const facts = await sql<Pick<CashMovement, "currency" | "kind" | "direction" | "method"> & {
      occurredOn: Date | string; amountMinor: string; categoryId: Id | null; categoryName: string | null;
    }>`
      select m.currency, m.kind, m.direction, m.method, m.occurred_on, sum(m.amount_minor) as amount_minor,
        c.id as category_id, c.name as category_name
      from cash_movements m
        left join expenses e on m.source_type = 'expense' and e.id = m.source_id
        left join expense_categories c on c.id = e.category_id
      where m.branch_id = any(${ids}::uuid[]) and m.occurred_on >= ${`${monthsEndingAt(today)[0]}-01`}::date
      group by m.currency, m.kind, m.direction, m.method, m.occurred_on, c.id, c.name`.execute(tx);
    return {
      today,
      month: today.slice(0, 7),
      currencies: moneyFigures({
        today,
        currencies: [...new Set(branches.rows.map((b) => b.currency.trim()))].sort(),
        facts: facts.rows.map((r) => ({
          currency: r.currency.trim(),
          kind: r.kind,
          direction: r.direction,
          method: r.method,
          occurredOn: day(r.occurredOn),
          amountMinor: Number(r.amountMinor),
          category: r.categoryId ? { id: r.categoryId, name: r.categoryName ?? "" } : null,
        })),
        due: await dueFacts(tx, ids, today),
      }),
    };
  });
}

/**
 * `dueFacts` of mocks/ops/reports.ts: per family, year and currency with
 * payment dates, what the month asks for and what is late. The family belongs
 * to the branch holding most of that year's net fees.
 */
async function dueFacts(tx: Tx, branchIds: Id[], today: IsoDate) {
  const { rows } = await sql<{ currency: string; net: string; paid: string; lines: ScheduleLine[] }>`
    with net as (
      select c.id, c.family_account_id as fam, c.academic_year_id as y, c.currency, c.branch_id,
        c.amount_minor + coalesce((select sum(a.amount_minor) from charge_adjustments a where a.charge_id = c.id), 0) as minor,
        coalesce((select sum(l.amount_minor) from payment_allocations l join payments p on p.id = l.payment_id
          where l.charge_id = c.id and p.status <> 'draft' and p.received_on <= ${today}::date), 0) as paid
      from charges c where c.lifecycle = 'active' and c.academic_year_id is not null),
    by_branch as (select fam, y, currency, branch_id, sum(minor) as minor, sum(paid) as paid from net group by 1, 2, 3, 4),
    families as (
      select fam, y, currency, sum(minor) as net, sum(paid) as paid,
        (array_agg(branch_id order by minor desc, branch_id))[1] as branch_id
      from by_branch group by 1, 2, 3)
    select btrim(f.currency) as currency, f.net, f.paid,
      (select jsonb_agg(jsonb_build_object('dueDate', l.due_date, 'amountMinor', l.amount_minor, 'label', l.label) order by l.due_date, l.position)
        from payment_schedule_lines l where l.schedule_id = s.id) as lines
    from families f join payment_schedules s on s.family_account_id = f.fam and s.academic_year_id = f.y and s.currency = f.currency
    where f.branch_id = any(${branchIds}::uuid[])
      and exists (select 1 from payment_schedule_lines l where l.schedule_id = s.id)`.execute(tx);
  const month = reportPeriod("month", today);
  return rows.map((r) => ({
    currency: r.currency,
    dueMinor: dueInPeriod(r.lines, Number(r.net), month),
    arrearsMinor: arrearsAt(r.lines, Number(r.net), Number(r.paid), today),
  }));
}

/** `GET /dashboard/students`: one small row per placement of the year. */
export function studentsDashboard(ctx: Ctx, q: { branchId: Id | null; academicYearId: Id }): Promise<StudentsDashboard> {
  const f = listAccess(ctx.actor, "view", "students");
  return snapshot(ctx, async (tx) => {
    const y = await tx.selectFrom("academicYears").select(["startDate", "endDate"]).where("id", "=", q.academicYearId).executeTakeFirst();
    if (!y) throw notFound("العام الدراسي");
    const mine = sql<SqlBool>`s.academic_year_id = ${q.academicYearId} and ${branchIs("s.branch_id", q.branchId)}
      and ${scopeCondition(f, { branch: "s.branch_id", section: "s.id" })}`;
    const placements = await sql<{
      studentId: Id; gender: Gender; gradeId: Id; status: string; startDate: Date | string; endDate: Date | string | null; returning: boolean;
    }>`
      select e.student_id, x.gender, s.grade_id, e.status, e.start_date, e.end_date,
        exists (select 1 from enrollments o join academic_years oy on oy.id = o.academic_year_id
          where o.student_id = e.student_id and oy.start_date < ${day(y.startDate)}::date) as returning
      from enrollments e join sections s on s.id = e.section_id join students x on x.id = e.student_id where ${mine}`.execute(tx);
    const grades = await sql<{ id: Id; name: string }>`
      select g.id, g.name from grades g join stages st on st.id = g.stage_id order by st."order", g."order"`.execute(tx);
    const sections = await sql<{ n: string }>`select count(*) as n from sections s where s.archived_at is null and ${mine}`.execute(tx);
    return studentFigures({
      today: await todayFor(tx, ctx.now, q.branchId),
      year: { startDate: day(y.startDate), endDate: day(y.endDate) },
      placements: placements.rows.map((p) => ({
        studentId: p.studentId,
        gender: p.gender,
        gradeId: p.gradeId,
        active: p.status === "active",
        withdrawn: p.status === "withdrawn",
        startDate: day(p.startDate),
        endDate: p.endDate === null ? null : day(p.endDate),
        returning: p.returning,
      })),
      grades: grades.rows,
      sections: Number(sections.rows[0]?.n ?? 0),
    });
  });
}

/** `GET /dashboard/activity`: the sensitive operations for whoever watches them, else the log. */
export async function activityDashboard(ctx: Ctx, { branchId }: { branchId: Id | null }): Promise<ActivityDashboard> {
  const oversight = accessFilter(ctx.actor.grants, "view", "oversight");
  const kind = isEmpty(oversight) ? "all" : "oversight";
  const f: AccessFilter = kind === "all" ? accessFilter(ctx.actor.grants, "view", "audit_log") : oversight;
  if (isEmpty(f)) throw forbidden();
  const { rows } = await sql<{
    id: Id; at: Date | string; action: string; entityType: string; entityId: Id; reason: string | null; actorName: string;
  }>`
    select l.id, l.at, l.action, l.entity_type, l.entity_id, l.reason, u.full_name as actor_name
    from audit_logs l join users u on u.id = l.actor_id
    where ${kind === "all" ? sql<SqlBool>`true` : sql<SqlBool>`l.action = any(${[...OVERSIGHT_ACTIONS]}::text[])`}
      and ${scopeCondition(f, { branch: "l.branch_id" })} and ${branchIs("l.branch_id", branchId)}
    order by l.at desc, l.id limit ${HOME_ACTIVITY}`.execute(ctx.db);
  return {
    kind,
    items: rows.map(({ id, at, action, entityType, entityId, reason, actorName }) => ({ id, at: ts(at), action, entityType, entityId, reason, actorName })),
  };
}
