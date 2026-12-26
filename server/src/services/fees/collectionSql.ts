/**
 * Which families are on «تحصيل الرسوم» and «تحصيل الشهر», decided in SQL so a
 * school's whole ledger is never loaded to show one page (01-database §10).
 * SQL filters, counts and sorts; the figures shown still come from the shared
 * functions, on the rows of the page only. The sums here follow
 * `familyAccountSummary` and `scheduleStatus` in shared/finance.ts, and a test
 * holds the two together (test/collection-figures.test.ts).
 */
import { sql, type Expression, type RawBuilder, type SqlBool } from "kysely";
import type { AccessFilter } from "@/shared/permissions";
import type { FamilyFilter, Id, IsoDate } from "@/shared/schemas";
import type { Db, Tx } from "../../db";
import { scopeCondition } from "../access";
import { payerNumberIs, phoneHas, wordsIn } from "../search";

type Q = Db | Tx;
const and = (parts: Expression<SqlBool>[]) => sql<SqlBool>`(${sql.join(parts, sql` and `)})`;

/**
 * Net, paid, and paid up to `asOf` of each active charge of the year, then per
 * family and currency. A cancelled charge counts in none of them.
 */
const yearTotals = (yearId: Id, asOf: IsoDate) => sql`
  year_charges as materialized (
    select c.id, c.family_account_id as fam, c.currency, c.lifecycle = 'active' as active, c.amount_minor
    from charges c where c.academic_year_id = ${yearId}),
  adjusted as (
    select a.charge_id, sum(a.amount_minor) as minor from charge_adjustments a
    join year_charges c on c.id = a.charge_id and c.active group by 1),
  allocated as (
    select a.charge_id, sum(a.amount_minor) as minor, sum(a.amount_minor) filter (where p.received_on <= ${asOf}::date) as to_date
    from payment_allocations a join payments p on p.id = a.payment_id and p.status <> 'draft'
    join year_charges c on c.id = a.charge_id and c.active group by 1),
  totals as (
    select c.fam, c.currency, bool_or(c.active) as active,
      coalesce(sum(c.amount_minor + coalesce(d.minor, 0)) filter (where c.active), 0) as net,
      coalesce(sum(l.minor), 0) as paid, coalesce(sum(l.to_date), 0) as paid_to_date
    from year_charges c left join adjusted d on d.charge_id = c.id left join allocated l on l.charge_id = c.id
    group by 1, 2)`;

/** What the year's payment dates ask for up to a day, before it is held to the net. */
const datesUpTo = (yearId: Id, upTo: IsoDate) => sql`
  dates as (
    select s.family_account_id as fam, s.currency, coalesce(sum(l.amount_minor) filter (where l.due_date <= ${upTo}::date), 0) as due
    from payment_schedules s join payment_schedule_lines l on l.schedule_id = s.id
    where s.academic_year_id = ${yearId} group by 1, 2)`;

/** Has a branch the caller may see: of the payer's children, or of a charge. */
const inScope = (f: AccessFilter, inBranch: (column: string) => Expression<SqlBool> = () => sql<SqlBool>`true`, yearId?: Id): Expression<SqlBool> => {
  const year = (column: string) => (yearId === undefined ? sql<SqlBool>`true` : sql<SqlBool>`${sql.ref(column)} = ${yearId}`);
  return sql<SqlBool>`(
    exists (select 1 from student_guardians sg join enrollments e on e.student_id = sg.student_id
            where sg.guardian_id = fa.guardian_id and sg.is_payer
              and ${scopeCondition(f, { branch: "e.branch_id" })} and ${inBranch("e.branch_id")} and ${year("e.academic_year_id")})
    or exists (select 1 from charges c where c.family_account_id = fa.id
              and ${scopeCondition(f, { branch: "c.branch_id" })} and ${inBranch("c.branch_id")} and ${year("c.academic_year_id")}))`;
};
const everywhere = { all: true } as AccessFilter;
const branchIs = (branchId: Id | null) => (column: string) =>
  branchId === null ? sql<SqlBool>`true` : sql<SqlBool>`${sql.ref(column)} = ${branchId}`;

/**
 * `familySearch`: the payer by name, phone or number, a child by name or number,
 * another guardian by name or phone. Every guardian and student is folded
 * once (`people`), not once per family.
 */
const people = (search: string) => sql`
  people as materialized (
    select g.id from guardians g
    where ${wordsIn(search, sql.ref("g.full_name"))} or ${phoneHas(search, "g.phone")} or ${phoneHas(search, "g.alt_phone")})`;
const searched = (search: string): Expression<SqlBool> =>
  search === ""
    ? sql<SqlBool>`true`
    : sql<SqlBool>`(${payerNumberIs(search, "fa.payer_number")} or fa.guardian_id in (select id from people)
    or fa.guardian_id in (select sg.guardian_id from student_guardians sg join student_guardians o on o.student_id = sg.student_id
                          join people on people.id = o.guardian_id where sg.is_payer)
    or fa.guardian_id in (select sg.guardian_id from student_guardians sg join students s on s.id = sg.student_id
                          where sg.is_payer and (${wordsIn(search, sql.ref("s.full_name"))}
                            or position(${search.toLowerCase()} in lower(s.student_number)) > 0)))`;

export type FamilyRowsQuery = { f: AccessFilter; yearId: Id; branchId: Id | null; search: string; asOf: IsoDate };

/** One row per family of the list (before the status filter) with what the filters and the sorting need. */
export const familyRowsSql = ({ f, yearId, branchId, search, asOf }: FamilyRowsQuery): RawBuilder<unknown> => sql`
  with ${yearTotals(yearId, asOf)}, ${datesUpTo(yearId, asOf)}, ${people(search)},
  figures as (
    select t.fam, sum(t.net - t.paid) as remaining,
      sum(case when d.fam is not null and t.active then greatest(0, least(d.due, t.net) - greatest(0, t.paid_to_date)) else 0 end) as overdue,
      bool_or(t.net - t.paid > 0) as owes, bool_or(t.net > 0) as charged, bool_or(d.fam is not null and t.active) as dated
    from totals t left join dates d on d.fam = t.fam and d.currency = t.currency group by 1),
  rows as (
    select fa.id, fa.created_at, ${payerNumberIs(search, "fa.payer_number")} as exact, g.full_name as name, coalesce(x.remaining, 0) as remaining, coalesce(x.overdue, 0) as overdue,
      coalesce(x.owes, false) as owes, coalesce(x.dated, false) as dated,
      case when x.overdue > 0 then 'overdue' when x.owes then 'remaining' when x.charged then 'paid' else 'none' end as standing
    from family_accounts fa join guardians g on g.id = fa.guardian_id left join figures x on x.fam = fa.id
    where ${and([inScope(everywhere, branchIs(branchId), yearId), inScope(f), searched(search)])})`;

/** `matchesFamilyFilter`, on those rows. */
export const filterSql = (filter: FamilyFilter | undefined): Expression<SqlBool> => {
  switch (filter) {
    case undefined:
      return sql<SqlBool>`true`;
    case "overdue":
      return sql<SqlBool>`standing = 'overdue'`;
    case "remaining":
      return sql<SqlBool>`owes`;
    case "paid":
      return sql<SqlBool>`standing = 'paid'`;
    case "no_schedule":
      return sql<SqlBool>`(owes and not dated)`;
  }
};

const SORTS: Record<string, RawBuilder<unknown>> = {
  // The browser's Arabic order (`localeCompare(…, "ar")`), from the same ICU rules.
  guardianName: sql`name collate "ar-x-icu"`,
  remaining: sql`remaining`,
  overdue: sql`overdue`,
};

export async function familyPage(
  q: Q,
  query: FamilyRowsQuery & { filter?: FamilyFilter; sortBy?: string; sortDir?: "asc" | "desc"; page: number; pageSize: number },
): Promise<{ ids: Id[]; total: number }> {
  const by = SORTS[query.sortBy ?? "guardianName"] ?? SORTS.guardianName!;
  const dir = query.sortDir === "desc" ? sql`desc` : sql`asc`;
  const { rows } = await sql<{ ids: Id[] | null; total: string }>`
    ${familyRowsSql(query)},
    chosen as (select * from rows where ${filterSql(query.filter)}),
    page as (select id, row_number() over (order by exact desc, ${by} ${dir}, created_at, id) as n from chosen
             order by n limit ${query.pageSize} offset ${(query.page - 1) * query.pageSize})
    select (select array_agg(id order by n) from page) as ids, (select count(*) from chosen) as total`.execute(q);
  return { ids: rows[0]?.ids ?? [], total: Number(rows[0]?.total ?? 0) };
}

export async function familyCounts(q: Q, query: FamilyRowsQuery) {
  const n = (filter: FamilyFilter) => sql<string>`count(*) filter (where ${filterSql(filter)})`;
  const { rows } = await sql<Record<"all" | "overdue" | "remaining" | "paid", string>>`
    ${familyRowsSql(query)}
    select count(*) as "all", ${n("overdue")} as overdue, ${n("remaining")} as remaining, ${n("paid")} as paid from rows`.execute(q);
  const r = rows[0]!;
  return { all: Number(r.all), overdue: Number(r.overdue), remaining: Number(r.remaining), paid: Number(r.paid) };
}

export type MonthFacts = {
  familyAccountId: Id;
  currency: string;
  guardianName: string;
  guardianPhone: string;
  childrenCount: number;
  netMinor: number;
  paidMinor: number;
  /** Those due by the end of the month: later ones change nothing in it. */
  lines: { dueDate: IsoDate; amountMinor: number; label: string }[];
  remindedAt: Date | null;
  remindedBy: string | null;
};

/**
 * The families that owe something on their dates up to the end of the month
 * (late, or still to come this month), with what `monthDue` needs to say what.
 */
export async function monthFacts(
  q: Q,
  { f, yearId, branchId, asOf, to }: { f: AccessFilter; yearId: Id; branchId: Id | null; asOf: IsoDate; to: IsoDate },
): Promise<MonthFacts[]> {
  const { rows } = await sql<Omit<MonthFacts, "childrenCount" | "netMinor" | "paidMinor"> & Record<"childrenCount" | "netMinor" | "paidMinor", string>>`
    with ${yearTotals(yearId, asOf)}, ${datesUpTo(yearId, to)},
    owing as materialized (
      select t.* from totals t join dates d on d.fam = t.fam and d.currency = t.currency
      where least(d.due, t.net) > greatest(0, t.paid_to_date)),
    lines as (
      select s.family_account_id as fam, s.currency,
        jsonb_agg(jsonb_build_object('dueDate', l.due_date, 'amountMinor', l.amount_minor, 'label', l.label) order by l.due_date, l.position) as list
      from payment_schedules s join payment_schedule_lines l on l.schedule_id = s.id
      where s.academic_year_id = ${yearId} and l.due_date <= ${to}::date group by 1, 2)
    select fa.id as "familyAccountId", btrim(o.currency) as currency, g.full_name as "guardianName", g.phone as "guardianPhone",
      o.net as "netMinor", o.paid_to_date as "paidMinor",
      (select count(*) from student_guardians sg join enrollments e on e.student_id = sg.student_id
        where sg.guardian_id = fa.guardian_id and sg.is_payer and e.academic_year_id = ${yearId} and e.status = 'active') as "childrenCount",
      d.list as lines,
      r.at as "remindedAt", u.full_name as "remindedBy"
    from owing o join family_accounts fa on fa.id = o.fam join guardians g on g.id = fa.guardian_id
    join lines d on d.fam = o.fam and d.currency = o.currency
    left join lateral (select a.at, a.actor_id from audit_logs a where a.action = 'family.remind' and a.entity_id = fa.id
                       order by a.at desc, a.id limit 1) r on true
    left join users u on u.id = r.actor_id
    where ${and([inScope(f), inScope(everywhere, branchIs(branchId))])}
    order by fa.created_at, fa.id, o.currency`.execute(q);
  return rows.map((r) => ({ ...r, childrenCount: Number(r.childrenCount), netMinor: Number(r.netMinor), paidMinor: Number(r.paidMinor) }));
}
