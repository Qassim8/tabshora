/**
 * «المحاسبة» (docs/server/02-api.md §7.9, DEC-048): the journal and the
 * overview, both read from the ledger (`cash_movements`). SQL chooses and
 * adds up the rows; what they mean is in `shared/journal.ts`.
 */
import { sql, type Selectable, type SqlBool } from "kysely";
import { accountingFigures, journalEntry, JOURNAL_KINDS } from "@/shared/journal";
import { validation } from "@/shared/errors";
import { periodProblem } from "@/shared/reports";
import type { AccountingOverview, CashMovement, Id, IsoDate, JournalEntryType, JournalPage } from "@/shared/schemas";
import { normalizeArabic } from "@/shared/text";
import type { DB } from "../../db/types";
import { listAccess, scopeCondition } from "../access";
import { day, type Ctx } from "../setup/common";
import { todayFor } from "../students/common";
import { movementOf } from "./common";
import { pageOf, snapshot, whole, type Raw } from "./read";

/**
 * `editedAwayIds` of shared/cashDay.ts in SQL: an expense row an edit
 * replaced (`x`), told by a later or a still standing row of its expense.
 */
const replaced = (x: string) => {
  const c = (name: string) => sql.ref(`${x}.${name}`);
  return sql<SqlBool>`(${c("kind")} = 'expense'
    and exists (select 1 from cash_movements r where r.reverses_movement_id = ${c("id")} and r.kind = 'expense_reversal')
    and exists (select 1 from cash_movements o where o.source_type = 'expense' and o.source_id = ${c("source_id")}
      and o.kind = 'expense' and o.id <> ${c("id")}
      and ((o.created_at, o.id) > (${c("created_at")}, ${c("id")})
        or not exists (select 1 from cash_movements b where b.reverses_movement_id = o.id and b.kind = 'expense_reversal'))))`;
};

export type JournalQuery = Raw & { branchId: Id | null; type?: JournalEntryType; sourceId?: Id; from?: IsoDate; to?: IsoDate };

type JournalRow = Selectable<DB["cashMovements"]> & {
  paymentId: Id | null;
  paymentNumber: string | null;
  payerName: string | null;
  description: string | null;
  categoryName: string | null;
  createdByName: string;
};

/** `GET /journal`: newest first. */
export async function journal(ctx: Ctx, raw: JournalQuery): Promise<JournalPage> {
  const f = listAccess(ctx.actor, "view", "oversight");
  const p = pageOf(raw, { sorts: { date: "m.occurred_on" }, defaultSort: "date", idColumn: "m.id" });
  const words = normalizeArabic(p.search ?? "");
  const has = (text: ReturnType<typeof sql>) => sql<SqlBool>`position(${words} in arabic_norm(coalesce(${text}, ''))) > 0`;
  const payer = sql`p.receipt #>> '{payer,fullName}'`;
  const where = whole([
    scopeCondition(f, { branch: "m.branch_id" }),
    ...(raw.branchId ? [sql<SqlBool>`m.branch_id = ${raw.branchId}`] : []),
    ...(raw.type ? [sql<SqlBool>`m.kind = any(${[...JOURNAL_KINDS[raw.type]]}::text[])`] : []),
    ...(raw.sourceId ? [sql<SqlBool>`m.source_id = ${raw.sourceId}`] : []),
    ...(raw.from ? [sql<SqlBool>`m.occurred_on >= ${raw.from}::date`] : []),
    ...(raw.to ? [sql<SqlBool>`m.occurred_on <= ${raw.to}::date`] : []),
    sql<SqlBool>`not ${replaced("m")}`,
    sql<SqlBool>`not exists (select 1 from cash_movements w where w.id = m.reverses_movement_id and m.kind = 'expense_reversal' and ${replaced("w")})`,
    ...(words
      ? [sql<SqlBool>`(${sql.join(
          [
            // journalNumber of shared/journal.ts.
            has(sql`'JE-' || to_char(m.occurred_on, 'YYYY') || '-' || right(replace(m.id::text, '-', ''), 10)`),
            has(sql`p.number`),
            has(payer),
            has(sql`e.description`),
            has(sql`c.name`),
          ],
          sql` or `,
        )})`]
      : []),
  ]);
  const from = sql`cash_movements m
    left join payments p on m.source_type = 'payment' and p.id = m.source_id
    left join expenses e on m.source_type = 'expense' and e.id = m.source_id
    left join expense_categories c on c.id = e.category_id
    join users u on u.id = m.created_by`;
  const dir = p.sortDir === "asc" ? sql`asc` : sql`desc`;
  return snapshot(ctx, async (tx) => {
    const total = await sql<{ n: string }>`select count(*) as n from ${from} where ${where}`.execute(tx);
    const { rows } = await sql<JournalRow>`
      select m.*, p.id as payment_id, p.number as payment_number, ${payer} as payer_name,
        e.description, c.name as category_name, u.full_name as created_by_name
      from ${from} where ${where}
      order by m.occurred_on ${dir}, m.created_at ${dir}, m.id
      limit ${p.pageSize} offset ${(p.page - 1) * p.pageSize}`.execute(tx);
    return {
      items: rows.map((r) =>
        journalEntry(movementOf(r), {
          payment: r.paymentId ? { id: r.paymentId, number: r.paymentNumber, payerName: r.payerName } : undefined,
          expense: r.description !== null ? { description: r.description, categoryName: r.categoryName ?? "" } : undefined,
          createdByName: r.createdByName,
        }),
      ),
      total: Number(total.rows[0]?.n ?? 0),
      page: p.page,
      pageSize: p.pageSize,
    };
  });
}

/** `GET /accounting/overview`: the branches in use, as the reports count them. */
export function accountingOverview(ctx: Ctx, q: { branchId: Id | null; from: IsoDate; to: IsoDate }): Promise<AccountingOverview> {
  const f = listAccess(ctx.actor, "view", "oversight");
  const { branchId, from, to } = q;
  const why = periodProblem({ kind: "custom", from, to });
  if (why) throw validation(why);
  return snapshot(ctx, async (tx) => {
    const today = await todayFor(tx, ctx.now, branchId);
    const scope = sql<SqlBool>`b.archived_at is null and ${scopeCondition(f, { branch: "b.id" })}
      and ${branchId ? sql<SqlBool>`b.id = ${branchId}` : sql<SqlBool>`true`}`;
    const currencies = await sql<{ currency: string }>`
      select distinct coalesce(b.operating_currency, s.reference_currency) as currency from branches b cross join school_settings s
      where ${scope} order by 1`.execute(tx);
    // One row a day, kind, method and category: the ledger grows, this hardly does.
    const facts = await sql<Pick<CashMovement, "currency" | "kind" | "direction" | "method"> & {
      occurredOn: Date | string; amountMinor: string; categoryId: Id | null; categoryName: string | null;
    }>`
      select m.currency, m.kind, m.direction, m.method, m.occurred_on, sum(m.amount_minor) as amount_minor,
        c.id as category_id, c.name as category_name
      from cash_movements m join branches b on b.id = m.branch_id
        left join expenses e on m.source_type = 'expense' and e.id = m.source_id
        left join expense_categories c on c.id = e.category_id
      where ${scope}
      group by m.currency, m.kind, m.direction, m.method, m.occurred_on, c.id, c.name`.execute(tx);
    const handed = await sql<{ currency: string; amountMinor: string }>`
      select d.currency, sum(d.handed_over_minor) as amount_minor
      from cash_day_closings d join branches b on b.id = d.branch_id
      where d.reopened_at is null and ${scope} group by d.currency`.execute(tx);
    return {
      from,
      to,
      today,
      currencies: accountingFigures({
        period: { from, to },
        today,
        currencies: currencies.rows.map((c) => c.currency.trim()),
        facts: facts.rows.map((r) => ({
          currency: r.currency.trim(),
          kind: r.kind,
          direction: r.direction,
          method: r.method,
          occurredOn: day(r.occurredOn),
          amountMinor: Number(r.amountMinor),
          category: r.categoryId ? { id: r.categoryId, name: r.categoryName ?? "" } : null,
        })),
        handedOver: handed.rows.map((h) => ({ currency: h.currency.trim(), amountMinor: Number(h.amountMinor) })),
      }),
    };
  });
}
